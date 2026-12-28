import { NextResponse } from "next/server"
import { z } from "zod"
import { createClient } from "@/lib/supabase/server"
import { getPlanAccess } from "@/lib/security/access"
import { parseJsonBody } from "@/lib/validations/api"

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const shareActionSchema = z.object({
  action: z.enum(["enable", "rotate", "revoke"]),
})

export async function POST(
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
        { error: "Only plan admins can manage share links" },
        { status: 403 }
      )
    }

    const jsonResult = await parseJsonBody(req)
    if (!jsonResult.ok) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
    }

    const parsed = shareActionSchema.safeParse(jsonResult.data)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid share action" },
        { status: 400 }
      )
    }

    const { action } = parsed.data
    let nextToken: string | null

    if (action === "enable") {
      if (typeof plan.share_token === "string" && UUID_REGEX.test(plan.share_token)) {
        return NextResponse.json({ share_token: plan.share_token })
      }
      nextToken = crypto.randomUUID()
    } else if (action === "rotate") {
      nextToken = crypto.randomUUID()
    } else {
      nextToken = null
    }

    const { error: updateError } = await supabase
      .from("plans")
      .update({
        share_token: nextToken,
        updated_at: new Date().toISOString(),
      })
      .eq("id", planId)

    if (updateError) {
      console.error("Failed to update share token (code:", updateError.code ?? "unknown", ")")
      return NextResponse.json({ error: "Failed to update share link" }, { status: 500 })
    }

    return NextResponse.json({ share_token: nextToken })
  } catch (err) {
    console.error("Share POST error:", err instanceof Error ? err.message : "unknown error")
    return NextResponse.json({ error: "Failed to update share link" }, { status: 500 })
  }
}
