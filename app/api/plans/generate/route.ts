import { after, NextResponse } from 'next/server'
import { streamText, Output } from 'ai'
import { createClient } from '@/lib/supabase/server'
import { buildPromptContext, itineraryResponseSchema } from '@/lib/ai/prompts'
import { getCoordinatesForLocation } from '@/lib/locationiq/geocode'
import { getItemSortScore, cleanseAndValidateItineraryItem } from '@/lib/itinerary/sort'
import { getPlanAccess } from '@/lib/security/access'
import { rateLimit } from '@/lib/security/rateLimiter'
import { AI_MODELS } from '@/lib/ai/models'
import { parseJsonBody } from '@/lib/validations/api'

import { z } from 'zod'

// Suppress AI SDK warnings (e.g. compatibility/responseFormat schema alerts on Groq)
;(globalThis as any).AI_SDK_LOG_WARNINGS = false

export const maxDuration = 60

const generateSchema = z.object({
  planId: z.string().uuid(),
  destination: z.object({ name: z.string().min(1).max(200), lat: z.number(), lng: z.number() }),
  startDate: z.string().min(1).refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid startDate'),
  endDate: z.string().min(1).refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid endDate'),
  budget: z.number().positive(),
  currency: z.string().length(3),
  groupId: z.string().min(1),
  saveToDb: z.boolean().optional(),
  preferences: z.object({
    tripType: z.string().max(100),
    pace: z.string().max(100),
    dietaryNotes: z.string().max(500).optional(),
    mustHaves: z.string().max(500).optional(),
    avoid: z.string().max(500).optional()
  })
})

export async function POST(req: Request) {
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const rateLimitResult = await rateLimit({
    userId: user.id,
    endpoint: '/api/plans/generate',
    limit: 5,
    windowMs: 60000,
  })
  if (!rateLimitResult.success) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please wait a minute before generating again." },
      { status: 429 }
    )
  }

  const jsonResult = await parseJsonBody(req)
  if (!jsonResult.ok || typeof jsonResult.data !== 'object' || jsonResult.data === null) {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const rawBody = jsonResult.data as { input?: unknown }
  const body = rawBody.input ?? jsonResult.data
  const parsed = generateSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid input" },
      { status: 400 }
    )
  }
  const { planId, destination, startDate, endDate, budget, currency, groupId, preferences, saveToDb } = parsed.data

  const start = new Date(startDate)
  const end = new Date(endDate)
  if (end < start) {
    return NextResponse.json({ error: "endDate must be on or after startDate" }, { status: 400 })
  }
  const days = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1
  if (days < 1 || days > 14) {
    return NextResponse.json({ error: "Trip duration must be between 1 and 14 days" }, { status: 400 })
  }

  // Verify plan exists and user is authorized using centralized access helper
  const { isAuthorized, isAdmin, plan } = await getPlanAccess(supabase, planId, user.id)

  if (!plan) {
    return NextResponse.json({ error: "Plan not found" }, { status: 404 })
  }

  if (!isAuthorized) {
    return NextResponse.json({ error: "Unauthorized access to plan" }, { status: 403 })
  }

  const expectedGroupId = plan.group_id ?? 'solo'
  if (groupId !== expectedGroupId) {
    return NextResponse.json({ error: "groupId does not match this plan" }, { status: 403 })
  }

  if (saveToDb !== false && !isAdmin) {
    return NextResponse.json(
      { error: "Only plan admins can overwrite the official itinerary" },
      { status: 403 }
    )
  }

  let members: any[] = []
  if (plan.group_id) {
    const { data: groupMembers } = await supabase
      .from('group_members')
      .select('user:profiles(*)')
      .eq('group_id', plan.group_id)
    members = groupMembers?.map((m: any) => m.user).filter(Boolean) || []
  } else {
    // Solo trip: fetch the current traveler's profile to pass their preferences to the LLM
    const { data: profile } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .single()
    if (profile) {
      members = [profile]
    }
  }

  const prompt = await buildPromptContext({
    destination, startDate, endDate, budget, currency, preferences, members
  })

  const fullPrompt = `${prompt}
  
  **Important Formatting Rules:**
  - Create ${days} days of itinerary.
  - Each day should have 3-5 distinct items (e.g. Morning, Afternoon, Evening).
  - You MUST adhere strictly to the JSON schema. Do NOT create top-level keys like "tripDetails", "groupMembers", or nested time-slots. The root object of your JSON response must contain ONLY "title" (string) and "days" (array of day objects). Each day object must contain "day_number" (number) and "itinerary_items" (array of itinerary items).
  `

  const model = AI_MODELS.structured

  try {
    const result = streamText({
      model,
      prompt: fullPrompt,
      maxOutputTokens: 4000,
      abortSignal: req.signal,
      output: Output.object({ schema: itineraryResponseSchema }),
      providerOptions: {
        groq: {
          structuredOutputs: false,
        },
      },
    })

    if (saveToDb !== false) {
      after(async () => {
        try {
          const object = await result.output
          if (object?.title) {
            await supabase.from('plans').update({ title: object.title }).eq('id', planId)
          }

          if (object?.days) {
            // Delete old itinerary items for this plan first to enable clean regeneration
            await supabase.from('itinerary_items').delete().eq('plan_id', planId)

            const itemsToInsert = []
            for (const day of object.days) {
              if (!day) continue

              const dayItems = (day.itinerary_items || []).filter(Boolean)
              dayItems.forEach(cleanseAndValidateItineraryItem)
              const sortedDayItems = [...dayItems].sort((a, b) => {
                return getItemSortScore(a) - getItemSortScore(b)
              })

              let sortOrder = 0
              for (const item of sortedDayItems) {
                let lat = item.lat
                let lng = item.lng

                // Only trigger forwardGeocode lookup if coordinates are missing/zero from the AI model response
                if (!lat || !lng) {
                  const coords = await getCoordinatesForLocation(item.location_name, destination.name)
                  lat = coords.lat
                  lng = coords.lng
                }

                itemsToInsert.push({
                  plan_id: planId,
                  day_number: day.day_number,
                  time_of_day: item.time_of_day,
                  title: item.title,
                  description: item.description,
                  location_name: item.location_name,
                  lat: lat || 0,
                  lng: lng || 0,
                  category: item.category,
                  duration_minutes: item.duration_minutes,
                  estimated_cost: item.estimated_cost,
                  sort_order: sortOrder++
                })
              }
            }

            if (itemsToInsert.length > 0) {
              await supabase.from('itinerary_items').insert(itemsToInsert)
            }
          }
        } catch (e) {
          console.error("Failed to parse and save generated itinerary", e)
        }
      })
    }

    return result.toTextStreamResponse()
  } catch (err) {
    console.error("Itinerary generation route error:", err)
    return NextResponse.json(
      { error: "AI itinerary generation service is momentarily unavailable. Please retry." },
      { status: 503 }
    )
  }
}
