import { NextResponse } from "next/server"
import { generateText } from "ai"
import { z } from "zod"
import { createClient } from "@/lib/supabase/server"
import { getPlanAccess } from "@/lib/security/access"
import { rateLimit } from "@/lib/security/rateLimiter"
import { AI_MODELS } from "@/lib/ai/models"
import { parseJsonBody } from "@/lib/validations/api"

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const recapPatchSchema = z.object({
  recap_text: z
    .string()
    .trim()
    .min(1, "Recap text cannot be empty")
    .max(2000, "Recap text must be 2000 characters or fewer"),
})

interface HighlightItem {
  day_number: number | null
  time_of_day: string | null
  title: string
  location_name: string | null
  category: string | null
}

function formatDateRange(startDate?: string | null, endDate?: string | null): string | null {
  if (!startDate) return null
  const start = new Date(startDate)
  if (Number.isNaN(start.getTime())) return null

  const fmt = (d: Date) =>
    d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })

  if (!endDate) return fmt(start)
  const end = new Date(endDate)
  if (Number.isNaN(end.getTime())) return fmt(start)
  return `${fmt(start)} – ${fmt(end)}`
}

function buildFallbackRecap(params: {
  title?: string | null
  destination?: string | null
  startDate?: string | null
  endDate?: string | null
  currency?: string | null
  highlights: HighlightItem[]
  totalExpenses: number
  memoriesCount: number
}): string {
  const destination = params.destination?.trim() || params.title?.trim() || "this destination"
  const tripName = params.title?.trim()
  const dateRange = formatDateRange(params.startDate, params.endDate)
  const dayNumbers = new Set(
    params.highlights
      .map((item) => item.day_number)
      .filter((day): day is number => typeof day === "number" && day > 0)
  )

  const lines: string[] = []
  const introTitle =
    tripName && tripName.toLowerCase() !== destination.toLowerCase()
      ? `${tripName} to ${destination}`
      : `our trip to ${destination}`
  const introWhen = dateRange ? ` (${dateRange})` : ""
  const introDays = dayNumbers.size > 0 ? ` spanning ${dayNumbers.size} day${dayNumbers.size === 1 ? "" : "s"}` : ""
  lines.push(`What a memorable journey on ${introTitle}${introWhen}${introDays}!`)

  const topTitles = params.highlights
    .map((h) => h.title?.trim())
    .filter((t): t is string => Boolean(t))
    .slice(0, 5)

  if (topTitles.length > 0) {
    lines.push(`Standout highlights included ${topTitles.join(", ")}.`)
  }

  const statsParts: string[] = []
  if (params.memoriesCount > 0) {
    statsParts.push(
      `${params.memoriesCount} shared memor${params.memoriesCount === 1 ? "y" : "ies"} captured`
    )
  }
  if (params.totalExpenses > 0) {
    const currency = params.currency?.trim() || "INR"
    const formattedTotal = new Intl.NumberFormat("en-US", {
      maximumFractionDigits: 0,
    }).format(Math.round(params.totalExpenses))
    statsParts.push(`${currency} ${formattedTotal} in tracked group expenses`)
  }

  if (statsParts.length > 0) {
    lines.push(`Along the way, the group logged ${statsParts.join(" and ")}.`)
  }

  lines.push("Here's to the moments made and the next adventure ahead!")

  return lines.join("\n\n").slice(0, 2000)
}

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ planId: string }> }
) {
  const { planId } = await params

  if (!UUID_REGEX.test(planId)) {
    return NextResponse.json({ error: "Plan not found" }, { status: 404 })
  }

  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const { isAuthorized, isAdmin, plan } = await getPlanAccess(supabase, planId, user.id)
    if (!plan || !isAuthorized) {
      return NextResponse.json({ error: "Plan not found" }, { status: 404 })
    }
    if (!isAdmin) {
      return NextResponse.json(
        { error: "Only plan admins can generate a trip recap" },
        { status: 403 }
      )
    }

    const rl = await rateLimit({
      userId: user.id,
      endpoint: "/api/plans/recap",
      limit: 5,
      windowMs: 60_000,
    })

    if (!rl.success) {
      return NextResponse.json(
        { error: "Rate limit exceeded. Please wait a minute before regenerating." },
        { status: 429 }
      )
    }

    const [itemsResult, expensesResult, memoriesResult] = await Promise.all([
      supabase
        .from("itinerary_items")
        .select("day_number, time_of_day, title, location_name, category")
        .eq("plan_id", planId)
        .eq("suggestion_status", "approved")
        .is("user_id", null)
        .order("day_number", { ascending: true })
        .order("sort_order", { ascending: true })
        .limit(18),
      supabase.from("plan_expenses").select("amount").eq("plan_id", planId),
      supabase
        .from("trip_memories")
        .select("id", { count: "exact", head: true })
        .eq("plan_id", planId),
    ])

    const highlights = (itemsResult.data ?? []) as HighlightItem[]
    const totalExpenses = (expensesResult.data ?? []).reduce(
      (sum, row) => sum + (Number(row.amount) || 0),
      0
    )
    const memoriesCount = memoriesResult.count ?? 0

    let recapText = ""
    let source: "ai" | "fallback" = "fallback"

    if (process.env.GROQ_API_KEY) {
      try {
        const highlightLines = highlights
          .map((item) => {
            const parts = [
              item.day_number ? `Day ${item.day_number}` : null,
              item.time_of_day || null,
              item.title,
              item.location_name ? `(${item.location_name})` : null,
            ].filter(Boolean)
            return `- ${parts.join(" · ")}`
          })
          .join("\n")

        const dateRange = formatDateRange(plan.start_date, plan.end_date)
        const prompt = [
          "Write a warm, vivid, shareable trip recap in 2–3 short paragraphs (under 180 words, plain text with no markdown headings or bullet lists).",
          "Keep it authentic and suitable for a public trip memories page. Do not invent private names, emails, or expenses that are not listed below.",
          `Trip Title: ${plan.title || plan.destination_name || "Group Trip"}`,
          `Destination: ${plan.destination_name || "Unknown"}`,
          dateRange ? `Dates: ${dateRange}` : null,
          `Tracked Memories Count: ${memoriesCount}`,
          totalExpenses > 0
            ? `Total Tracked Group Spend: ${plan.currency || "INR"} ${Math.round(totalExpenses)}`
            : null,
          highlightLines
            ? `Top Approved Highlights:\n${highlightLines}`
            : "Top Approved Highlights: None recorded yet.",
        ]
          .filter(Boolean)
          .join("\n")

        const { text } = await generateText({
          model: AI_MODELS.chat,
          prompt,
          maxOutputTokens: 450,
          abortSignal: AbortSignal.timeout(15_000),
        })

        const cleaned = text.trim().slice(0, 2000)
        if (cleaned.length > 0) {
          recapText = cleaned
          source = "ai"
        }
      } catch (aiErr) {
        console.error(
          "AI recap generation failed, using deterministic fallback:",
          aiErr instanceof Error ? aiErr.message : "unknown error"
        )
      }
    }

    if (!recapText) {
      recapText = buildFallbackRecap({
        title: plan.title,
        destination: plan.destination_name,
        startDate: plan.start_date,
        endDate: plan.end_date,
        currency: plan.currency,
        highlights,
        totalExpenses,
        memoriesCount,
      })
      source = "fallback"
    }

    const { error: updateError } = await supabase
      .from("plans")
      .update({
        recap_text: recapText,
        updated_at: new Date().toISOString(),
      })
      .eq("id", planId)

    if (updateError) {
      console.error("Failed to save generated trip recap (code:", updateError.code ?? "unknown", ")")
      return NextResponse.json({ error: "Failed to save trip recap" }, { status: 500 })
    }

    return NextResponse.json({ recap_text: recapText, source })
  } catch (err) {
    console.error("Recap POST error:", err instanceof Error ? err.message : "unknown error")
    return NextResponse.json({ error: "Failed to generate trip recap" }, { status: 500 })
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ planId: string }> }
) {
  const { planId } = await params

  if (!UUID_REGEX.test(planId)) {
    return NextResponse.json({ error: "Plan not found" }, { status: 404 })
  }

  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const { isAuthorized, isAdmin, plan } = await getPlanAccess(supabase, planId, user.id)
    if (!plan || !isAuthorized) {
      return NextResponse.json({ error: "Plan not found" }, { status: 404 })
    }
    if (!isAdmin) {
      return NextResponse.json(
        { error: "Only plan admins can edit the trip recap" },
        { status: 403 }
      )
    }

    const jsonResult = await parseJsonBody(req)
    if (!jsonResult.ok) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
    }

    const parsed = recapPatchSchema.safeParse(jsonResult.data)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid recap text" },
        { status: 400 }
      )
    }

    const { error: updateError } = await supabase
      .from("plans")
      .update({
        recap_text: parsed.data.recap_text,
        updated_at: new Date().toISOString(),
      })
      .eq("id", planId)

    if (updateError) {
      console.error("Failed to update trip recap (code:", updateError.code ?? "unknown", ")")
      return NextResponse.json({ error: "Failed to update trip recap" }, { status: 500 })
    }

    return NextResponse.json({ recap_text: parsed.data.recap_text })
  } catch (err) {
    console.error("Recap PATCH error:", err instanceof Error ? err.message : "unknown error")
    return NextResponse.json({ error: "Failed to update trip recap" }, { status: 500 })
  }
}
