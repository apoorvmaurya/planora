import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { generateObject } from 'ai'
import { getCoordinatesForLocation } from "@/lib/locationiq/geocode"
import { z } from 'zod'
import { getPlanAccess } from "@/lib/security/access"
import { AI_MODELS } from "@/lib/ai/models"
import { rateLimit } from "@/lib/security/rateLimiter"
import { parseJsonBody } from "@/lib/validations/api"

export async function POST(req: Request, { params }: { params: Promise<{ planId: string }> }) {
  const { planId } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  // Check plan access BEFORE touching any item records
  const { isAuthorized, isAdmin, plan } = await getPlanAccess(supabase, planId, user.id)
  if (!plan) return NextResponse.json({ error: "Plan not found" }, { status: 404 })
  if (!isAuthorized) return NextResponse.json({ error: "Access denied" }, { status: 403 })

  const rateLimitResult = await rateLimit({
    userId: user.id,
    endpoint: '/api/plans/[planId]/resuggest',
    limit: 10,
    windowMs: 60000,
  })
  if (!rateLimitResult.success) {
    return NextResponse.json({ error: "Rate limit exceeded. Please wait a minute." }, { status: 429 })
  }

  const jsonResult = await parseJsonBody(req)
  if (!jsonResult.ok || typeof jsonResult.data !== 'object' || jsonResult.data === null) {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }
  const body = jsonResult.data as { item_id?: unknown; itemId?: unknown }
  const item_id = typeof body.item_id === 'string'
    ? body.item_id
    : typeof body.itemId === 'string'
      ? body.itemId
      : ''
  if (!item_id) return NextResponse.json({ error: "Missing item_id" }, { status: 400 })

  const { data: item } = await supabase
    .from('itinerary_items')
    .select('*')
    .eq('id', item_id)
    .eq('plan_id', planId)
    .single()
  if (!item) return NextResponse.json({ error: "Item not found" }, { status: 404 })

  const isSuggestionAuthor = item.suggestion_status === 'suggestion' && item.created_by === user.id
  if (plan.group_id && !isAdmin && !isSuggestionAuthor) {
    return NextResponse.json(
      { error: "Only admins or the suggestion author can resuggest this item" },
      { status: 403 }
    )
  }

  try {
    const { data: existingItems } = await supabase
      .from('itinerary_items')
      .select('title, location_name')
      .eq('plan_id', planId)

    const forbidList = existingItems?.map((i: any) => `- "${i.title}" at ${i.location_name}`).join('\n') || "None"

    const { object: newItemData } = await generateObject({
      model: AI_MODELS.structured,
      providerOptions: {
        groq: {
          structuredOutputs: false,
        },
      },
      schema: z.object({
        title: z.string(),
        description: z.string(),
        time_of_day: z.enum(['Morning', 'Afternoon', 'Evening', 'Night']),
        location_name: z.string(),
        category: z.enum(['activity', 'food', 'transport', 'accommodation', 'leisure']),
        duration_minutes: z.number(),
        estimated_cost: z.number()
      }),
      prompt: `You are an expert travel planner AI for Planora.
The group is traveling to ${plan.destination_name}.
They previously had an itinerary item for ${item.time_of_day}:
Title: ${item.title}
Description: ${item.description}
Cost: ${item.estimated_cost} ${plan.currency}

We need to generate a SINGLE alternative itinerary item that fits the same time of day (${item.time_of_day}) and similar budget.

CRITICAL NEGATIVE CONSTRAINTS (DEDUPLICATION):
The alternative item MUST NOT be any of the following items that are already scheduled on the itinerary:
${forbidList}

Please generate an alternative item that is completely different and distinct from "${item.title}" and all items in the forbid list above. Format your response strictly as a JSON object adhering to the schema.`,
    })

    const { lat, lng } = await getCoordinatesForLocation(newItemData.location_name, plan?.destination_name)

    // Update the item scoped to planId
    const { data: updatedItem, error: updateError } = await supabase
      .from('itinerary_items')
      .update({
        title: `[Tie-Breaker] ${newItemData.title}`,
        description: newItemData.description,
        location_name: newItemData.location_name,
        lat: lat,
        lng: lng,
        category: newItemData.category,
        duration_minutes: newItemData.duration_minutes,
        estimated_cost: newItemData.estimated_cost,
        history: [...(Array.isArray(item.history) ? item.history : []), {
          title: item.title,
          description: item.description,
          time_of_day: item.time_of_day,
          location_name: item.location_name,
          lat: item.lat,
          lng: item.lng,
          category: item.category,
          duration_minutes: item.duration_minutes,
          estimated_cost: item.estimated_cost,
          saved_at: new Date().toISOString()
        }]
      })
      .eq('id', item_id)
      .eq('plan_id', planId)
      .select()
      .single()

    if (updateError) throw updateError

    // Reset votes
    await supabase.from('member_votes').delete().eq('item_id', item_id).eq('plan_id', planId)

    return NextResponse.json({ success: true, item: updatedItem })
  } catch (error) {
    console.error("Resuggest error:", error)
    return NextResponse.json({ error: "Failed to generate alternative suggestion" }, { status: 500 })
  }
}
