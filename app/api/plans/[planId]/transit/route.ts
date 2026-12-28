import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { generateObject } from 'ai'
import { z } from 'zod'
import { AI_MODELS } from "@/lib/ai/models"
import { getPlanAccess } from "@/lib/security/access"
import { rateLimit } from "@/lib/security/rateLimiter"
import { parseJsonBody } from "@/lib/validations/api"

const transitSchema = z.object({
  options: z.array(
    z.object({
      type: z.enum(['flight', 'train', 'bus', 'driving']),
      title: z.string(),
      details: z.string(),
      cost: z.string()
    })
  )
})

export async function GET(
  req: Request,
  { params }: { params: Promise<{ planId: string }> }
) {
  try {
    const { planId } = await params
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const { isAuthorized, plan } = await getPlanAccess(supabase, planId, user.id)
    if (!plan) return NextResponse.json({ error: "Plan not found" }, { status: 404 })
    if (!isAuthorized) return NextResponse.json({ error: "Access denied" }, { status: 403 })

    const { searchParams } = new URL(req.url)
    const origin = (searchParams.get('city') || searchParams.get('origin') || '').trim()
    if (!origin) {
      return NextResponse.json({ error: "Origin city is required" }, { status: 400 })
    }

    const destination = (searchParams.get('destination') || plan.destination_name || "Destination").trim()
    const currency = plan.currency || "USD"

    // Rate limit
    const rateLimitRes = await rateLimit({
      userId: user.id,
      endpoint: '/api/plans/[planId]/transit',
      limit: 20,
      windowMs: 60000
    })
    if (!rateLimitRes.success) {
      return NextResponse.json({ error: "Too many transit requests. Please wait a minute." }, { status: 429 })
    }

    const { object } = await generateObject({
      model: AI_MODELS.structured,
      schema: transitSchema,
      prompt: `Suggest 3 realistic transit options to travel from ${origin} to ${destination}. Provide a mix of speed and budget if applicable. Provide cost estimates in ${currency}.`,
      abortSignal: req.signal,
    })

    return NextResponse.json(object)
  } catch (error) {
    console.error("Transit suggestion error:", error)
    return NextResponse.json({ error: "Failed to generate transit options" }, { status: 500 })
  }
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ planId: string }> }
) {
  try {
    const { planId } = await params
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const { isAuthorized, plan } = await getPlanAccess(supabase, planId, user.id)
    if (!plan) return NextResponse.json({ error: "Plan not found" }, { status: 404 })
    if (!isAuthorized) return NextResponse.json({ error: "Access denied" }, { status: 403 })

    const jsonResult = await parseJsonBody(req)
    if (!jsonResult.ok || typeof jsonResult.data !== 'object' || jsonResult.data === null) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
    }
    const body = jsonResult.data as { origin?: unknown; city?: unknown; destination?: unknown }
    const origin = (
      typeof body.origin === 'string'
        ? body.origin
        : typeof body.city === 'string'
          ? body.city
          : ''
    ).trim()
    const destination = (
      typeof body.destination === 'string' && body.destination.trim()
        ? body.destination
        : plan.destination_name || "Destination"
    ).trim()
    const currency = plan.currency || "USD"

    if (!origin) {
      return NextResponse.json({ error: "Missing origin" }, { status: 400 })
    }

    // Rate limit
    const rateLimitRes = await rateLimit({
      userId: user.id,
      endpoint: '/api/plans/[planId]/transit',
      limit: 20,
      windowMs: 60000
    })
    if (!rateLimitRes.success) {
      return NextResponse.json({ error: "Too many transit requests. Please wait a minute." }, { status: 429 })
    }

    const { object } = await generateObject({
      model: AI_MODELS.structured,
      schema: transitSchema,
      prompt: `Suggest 3 realistic transit options to travel from ${origin} to ${destination}. Provide a mix of speed and budget if applicable. Provide cost estimates in ${currency}.`,
      abortSignal: req.signal,
    })

    return NextResponse.json(object)
  } catch (error) {
    console.error("Transit suggestion error:", error)
    return NextResponse.json({ error: "Failed to generate transit options" }, { status: 500 })
  }
}
