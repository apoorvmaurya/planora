import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { getPlanAccess } from "@/lib/security/access"
import { parseJsonBody } from "@/lib/validations/api"

export async function POST(req: Request, { params }: { params: Promise<{ planId: string, itemId: string }> }) {
  const { planId, itemId } = await params
  const supabase = await createClient()
  
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { isAuthorized, isAdmin, plan } = await getPlanAccess(supabase, planId, user.id)
  if (!plan) return NextResponse.json({ error: "Plan not found" }, { status: 404 })
  if (!isAuthorized) return NextResponse.json({ error: "Access denied" }, { status: 403 })
  if (!isAdmin && plan.group_id) {
    return NextResponse.json({ error: "Only admins can restore previous item versions" }, { status: 403 })
  }

  const jsonResult = await parseJsonBody(req)
  if (!jsonResult.ok || typeof jsonResult.data !== 'object' || jsonResult.data === null) {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }
  const { historyIndex } = jsonResult.data as { historyIndex?: unknown }
  if (typeof historyIndex !== 'number' || !Number.isInteger(historyIndex) || historyIndex < 0) {
    return NextResponse.json({ error: "Valid historyIndex is required" }, { status: 400 })
  }

  const { data: item } = await supabase
    .from('itinerary_items')
    .select('*')
    .eq('id', itemId)
    .eq('plan_id', planId)
    .single()
  if (!item) return NextResponse.json({ error: "Item not found" }, { status: 404 })

  if (!Array.isArray(item.history) || !item.history[historyIndex]) {
    return NextResponse.json({ error: "History entry not found" }, { status: 404 })
  }

  const restoredState = item.history[historyIndex]

  const { data: updatedItem, error } = await supabase
    .from('itinerary_items')
    .update({
      title: restoredState.title,
      description: restoredState.description,
      time_of_day: restoredState.time_of_day,
      location_name: restoredState.location_name,
      lat: restoredState.lat,
      lng: restoredState.lng,
      category: restoredState.category,
      duration_minutes: restoredState.duration_minutes,
      estimated_cost: restoredState.estimated_cost
    })
    .eq('id', itemId)
    .eq('plan_id', planId)
    .select()
    .single()

  if (error) {
    console.error("Restore item error:", error)
    return NextResponse.json({ error: "Failed to restore item" }, { status: 500 })
  }

  // Reset votes since the item changed back
  await supabase.from('member_votes').delete().eq('item_id', itemId).eq('plan_id', planId)

  return NextResponse.json({ success: true, item: updatedItem })
}
