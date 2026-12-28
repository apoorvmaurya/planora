import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { rateLimit } from '@/lib/security/rateLimiter'
import { parseJsonBody } from '@/lib/validations/api'
import { z } from 'zod'

const createSchema = z
  .object({
    destination: z.object({ name: z.string().min(1).max(200), lat: z.number(), lng: z.number() }),
    startDate: z.string().min(1).refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid startDate'),
    endDate: z.string().min(1).refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid endDate'),
    budget: z.number().positive(),
    currency: z.string().length(3),
    groupId: z.string().min(1),
    preferences: z.object({
      tripType: z.string().max(100),
      pace: z.string().max(100),
      dietaryNotes: z.string().max(500).optional(),
      mustHaves: z.string().max(500).optional(),
      avoid: z.string().max(500).optional()
    })
  })
  .refine((data) => new Date(data.endDate) >= new Date(data.startDate), {
    message: 'endDate must be on or after startDate',
    path: ['endDate'],
  })

export async function POST(req: Request) {
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const jsonResult = await parseJsonBody(req)
  if (!jsonResult.ok) {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const parsed = createSchema.safeParse(jsonResult.data)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid input" },
      { status: 400 }
    )
  }
  const { destination, startDate, endDate, budget, currency, groupId, preferences } = parsed.data

  // Rate Limiting (max 10 requests per minute per user) via service-role helper
  const rateLimitResult = await rateLimit({
    userId: user.id,
    endpoint: '/api/plans/create',
    limit: 10,
    windowMs: 60000,
  })

  if (!rateLimitResult.success) {
    return NextResponse.json({ error: "Rate limit exceeded. Please try again later." }, { status: 429 })
  }

  const { data: plan, error: planError } = await supabase
    .from('plans')
    .insert({
      group_id: groupId === 'solo' ? null : groupId,
      title: `Trip to ${destination.name}`,
      description: `A ${preferences.pace} ${preferences.tripType} trip.`,
      destination_name: destination.name,
      destination_lat: destination.lat,
      destination_lng: destination.lng,
      start_date: startDate,
      end_date: endDate,
      budget_total: budget,
      currency: currency.toUpperCase(),
      created_by: user.id,
      status: 'draft'
    })
    .select()
    .single()

  if (planError) {
    console.error("Create plan error:", planError)
    return NextResponse.json({ error: "Failed to create plan" }, { status: 500 })
  }

  return NextResponse.json({ planId: plan.id })
}
