import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { rateLimit } from '@/lib/security/rateLimiter'
import { parseJsonBody } from '@/lib/validations/api'
import { getTemplateBySlug, type TemplateActivityCategory, type TemplateTimeOfDay } from '@/lib/data/templates'

const fromTemplateSchema = z.object({
  templateSlug: z.string().trim().min(1, 'Template slug is required').max(100),
  startDate: z
    .string()
    .trim()
    .refine((value) => !Number.isNaN(Date.parse(value)), 'Invalid startDate')
    .optional(),
  groupId: z.string().uuid('Invalid groupId').optional(),
  title: z.string().trim().min(1, 'Title cannot be empty').max(120).optional(),
})

const TIME_OF_DAY_MAP: Record<TemplateTimeOfDay, 'Morning' | 'Afternoon' | 'Evening'> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
}

const CATEGORY_MAP: Record<TemplateActivityCategory, string> = {
  sightseeing: 'activity',
  food: 'food',
  transport: 'transport',
  accommodation: 'accommodation',
  activity: 'activity',
}

function formatUtcDate(date: Date): string {
  return date.toISOString().split('T')[0]
}

function resolveStartAndEndDates(rawStartDate: string | undefined, days: number) {
  let start: Date
  if (rawStartDate) {
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(rawStartDate)
      ? `${rawStartDate}T00:00:00.000Z`
      : rawStartDate
    const parsed = new Date(iso)
    start = new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()))
  } else {
    const now = new Date()
    start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 14))
  }

  const end = new Date(start)
  end.setUTCDate(end.getUTCDate() + Math.max(days - 1, 0))

  return {
    startDate: formatUtcDate(start),
    endDate: formatUtcDate(end),
  }
}

export async function POST(req: Request) {
  const supabase = await createClient()
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const rateLimitResult = await rateLimit({
    userId: user.id,
    endpoint: '/api/plans/from-template',
    limit: 10,
    windowMs: 60000,
  })

  if (!rateLimitResult.success) {
    return NextResponse.json(
      { error: 'Rate limit exceeded. Please try again later.' },
      { status: 429 }
    )
  }

  const jsonResult = await parseJsonBody(req)
  if (!jsonResult.ok) {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const parsed = fromTemplateSchema.safeParse(jsonResult.data)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid input' },
      { status: 400 }
    )
  }

  const { templateSlug, startDate: rawStartDate, groupId, title } = parsed.data
  const template = getTemplateBySlug(templateSlug)
  if (!template) {
    return NextResponse.json({ error: 'Template not found' }, { status: 404 })
  }

  if (groupId) {
    const { data: membership, error: membershipError } = await supabase
      .from('group_members')
      .select('role')
      .eq('group_id', groupId)
      .eq('user_id', user.id)
      .maybeSingle()

    if (membershipError) {
      console.error('Template clone group membership check error:', membershipError.code ?? 'unknown')
      return NextResponse.json({ error: 'Failed to verify group access' }, { status: 500 })
    }

    if (!membership) {
      return NextResponse.json({ error: 'You are not a member of this group' }, { status: 403 })
    }

    if (membership.role !== 'admin') {
      return NextResponse.json(
        { error: 'Only group admins can create a plan for this group' },
        { status: 403 }
      )
    }
  }

  const { startDate, endDate } = resolveStartAndEndDates(rawStartDate, template.days)

  const { data: plan, error: planError } = await supabase
    .from('plans')
    .insert({
      group_id: groupId ?? null,
      created_by: user.id,
      title: title ?? template.title,
      description: template.summary,
      destination_name:
        template.destination.toLowerCase() === template.country.toLowerCase()
          ? template.destination
          : `${template.destination}, ${template.country}`,
      destination_lat: template.lat,
      destination_lng: template.lng,
      start_date: startDate,
      end_date: endDate,
      status: 'draft',
      currency: template.currency,
      budget_total: template.estimatedBudget,
    })
    .select('id')
    .single()

  if (planError || !plan) {
    console.error('Create plan from template error:', planError?.code ?? 'unknown')
    return NextResponse.json({ error: 'Failed to create plan from template' }, { status: 500 })
  }

  const dayCounters: Record<number, number> = {}
  const itemsToInsert = template.activities.map((activity) => {
    const dayNum = activity.day_number
    const sortOrder = dayCounters[dayNum] ?? 0
    dayCounters[dayNum] = sortOrder + 1

    return {
      plan_id: plan.id,
      day_number: dayNum,
      time_of_day: TIME_OF_DAY_MAP[activity.time_of_day],
      category: CATEGORY_MAP[activity.category],
      title: activity.title,
      description: activity.description,
      location_name: activity.location_name,
      lat: activity.lat ?? template.lat,
      lng: activity.lng ?? template.lng,
      duration_minutes: activity.duration_minutes ?? 120,
      estimated_cost: activity.estimated_cost,
      sort_order: sortOrder,
      suggestion_status: 'approved',
      created_by: user.id,
    }
  })

  const { error: itemsError } = await supabase
    .from('itinerary_items')
    .insert(itemsToInsert)

  if (itemsError) {
    console.error('Insert template itinerary items error:', itemsError.code ?? 'unknown')
    // Best-effort cleanup so we don't leave an empty draft plan behind
    await supabase.from('plans').delete().eq('id', plan.id)
    return NextResponse.json(
      { error: 'Failed to populate template itinerary' },
      { status: 500 }
    )
  }

  return NextResponse.json({ planId: plan.id }, { status: 201 })
}
