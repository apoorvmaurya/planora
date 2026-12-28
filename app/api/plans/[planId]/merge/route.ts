import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { getCoordinatesForLocation } from "@/lib/locationiq/geocode"
import { reorderDayItems } from "@/lib/itinerary/sort"
import { getPlanAccess } from "@/lib/security/access"
import { parseJsonBody, planMergeSchema } from "@/lib/validations/api"

export async function POST(
  req: Request,
  { params }: { params: Promise<{ planId: string }> }
) {
  const { planId } = await params
  const supabase = await createClient()

  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  try {
    const jsonResult = await parseJsonBody(req)
    if (!jsonResult.ok) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
    }

    const parsed = planMergeSchema.safeParse(jsonResult.data)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid merge payload" },
        { status: 400 }
      )
    }

    const {
      title,
      start_date,
      end_date,
      budget_total,
      currency,
      keep_items,
      new_items,
      items: legacyItems,
    } = parsed.data

    const { isAuthorized, isAdmin, plan } = await getPlanAccess(supabase, planId, user.id)

    if (!plan) {
      return NextResponse.json({ error: "Plan not found" }, { status: 404 })
    }

    if (!isAuthorized) {
      return NextResponse.json({ error: "Not a member of this plan's group" }, { status: 403 })
    }

    const hasMetadataMutation =
      title !== undefined ||
      start_date !== undefined ||
      end_date !== undefined ||
      budget_total !== undefined ||
      currency !== undefined

    // Support both the edit page contract ({ keep_items, new_items, ... }) and legacy ({ title, items })
    const incomingItems = new_items ?? legacyItems ?? []
    const isKeepMergeMode = Array.isArray(keep_items)

    // Geocode and prep items for insertion
    const itemsToInsert = []
    const sortOrderCounter: Record<number, number> = {}
    const affectedDays = new Set<number>()

    for (const item of incomingItems) {
      let lat = item.lat
      let lng = item.lng

      const dayNum = item.day_number ?? 1
      affectedDays.add(dayNum)
      if (sortOrderCounter[dayNum] === undefined) {
        sortOrderCounter[dayNum] = 0
      }

      // Geocode if missing coordinates or coordinates are zero
      const hasValidCoords = lat && lng && Math.abs(lat) > 0.001 && Math.abs(lng) > 0.001
      if (!hasValidCoords && item.location_name) {
        const coords = await getCoordinatesForLocation(item.location_name, plan.destination_name)
        lat = coords.lat
        lng = coords.lng
      }

      itemsToInsert.push({
        plan_id: planId,
        day_number: dayNum,
        time_of_day: item.time_of_day,
        title: item.title,
        description: item.description || "",
        location_name: item.location_name || "",
        lat: lat || 0,
        lng: lng || 0,
        category: item.category || "activity",
        duration_minutes: item.duration_minutes ?? 60,
        estimated_cost: item.estimated_cost ?? 0,
        sort_order: sortOrderCounter[dayNum]++,
        // Server-derived role only: never trust client-supplied is_admin
        suggestion_status: isAdmin ? "approved" : "suggestion",
        created_by: user.id,
      })
    }

    if (isAdmin) {
      if (hasMetadataMutation) {
        const metadataUpdates: Record<string, unknown> = {
          updated_at: new Date().toISOString(),
        }
        if (title !== undefined) metadataUpdates.title = title
        if (start_date !== undefined) metadataUpdates.start_date = start_date
        if (end_date !== undefined) metadataUpdates.end_date = end_date
        if (budget_total !== undefined) metadataUpdates.budget_total = budget_total
        if (currency !== undefined) metadataUpdates.currency = currency.toUpperCase()

        const { error: planUpdateErr } = await supabase
          .from("plans")
          .update(metadataUpdates)
          .eq("id", planId)

        if (planUpdateErr) throw planUpdateErr
      }

      if (isKeepMergeMode) {
        // Delete only items belonging to this plan that are NOT in keep_items
        const { data: existingRows, error: fetchExistingErr } = await supabase
          .from("itinerary_items")
          .select("id, day_number")
          .eq("plan_id", planId)

        if (fetchExistingErr) throw fetchExistingErr

        const keepSet = new Set(keep_items)
        const idsToDelete = (existingRows || [])
          .filter((row) => !keepSet.has(row.id))
          .map((row) => {
            affectedDays.add(row.day_number)
            return row.id
          })

        if (idsToDelete.length > 0) {
          const { error: deleteError } = await supabase
            .from("itinerary_items")
            .delete()
            .eq("plan_id", planId)
            .in("id", idsToDelete)

          if (deleteError) throw deleteError
        }
      } else {
        // Legacy full overwrite mode
        const { error: deleteError } = await supabase
          .from("itinerary_items")
          .delete()
          .eq("plan_id", planId)

        if (deleteError) throw deleteError
      }

      if (itemsToInsert.length > 0) {
        const { error: insertError } = await supabase
          .from("itinerary_items")
          .insert(itemsToInsert)

        if (insertError) throw insertError
      }

      for (const dayNum of affectedDays) {
        await reorderDayItems(supabase, planId, dayNum)
      }

      return NextResponse.json({ success: true, proposed: false })
    } else {
      // Non-admin member flow: NEVER mutate plan metadata/status or delete existing items.
      if (itemsToInsert.length > 0) {
        const { error: insertError } = await supabase
          .from("itinerary_items")
          .insert(itemsToInsert)

        if (insertError) throw insertError
      }

      for (const dayNum of affectedDays) {
        await reorderDayItems(supabase, planId, dayNum)
      }

      return NextResponse.json({ success: true, proposed: true })
    }
  } catch (error) {
    console.error("Merge itinerary error:", error)
    return NextResponse.json({ error: "Failed to merge itinerary" }, { status: 500 })
  }
}
