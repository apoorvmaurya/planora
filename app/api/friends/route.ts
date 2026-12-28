import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { z } from "zod"
import { parseJsonBody } from "@/lib/validations/api"

const friendCreateSchema = z.object({
  addressee_id: z.string().uuid("Valid addressee_id is required"),
})

const friendUpdateSchema = z.object({
  id: z.string().uuid("Valid friendship id is required"),
  status: z.enum(["accepted", "rejected"]),
})

export async function POST(req: Request) {
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const jsonResult = await parseJsonBody(req)
  if (!jsonResult.ok) return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })

  const parsed = friendCreateSchema.safeParse(jsonResult.data)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid addressee_id" }, { status: 400 })
  }
  const { addressee_id } = parsed.data

  if (addressee_id === user.id) {
    return NextResponse.json({ error: "Cannot send a friend request to yourself" }, { status: 400 })
  }

  const { data, error } = await supabase
    .from("friendships")
    .insert({ requester_id: user.id, addressee_id, status: 'pending' })
    .select()
    .single()

  if (error) {
    console.error("Create friendship error:", error)
    return NextResponse.json({ error: "Failed to send friend request" }, { status: 500 })
  }
  return NextResponse.json(data)
}

export async function PATCH(req: Request) {
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const jsonResult = await parseJsonBody(req)
  if (!jsonResult.ok) return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })

  const parsed = friendUpdateSchema.safeParse(jsonResult.data)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid friendship update" }, { status: 400 })
  }
  const { id, status } = parsed.data

  // Verify the user is the addressee
  const { error } = await supabase
    .from("friendships")
    .update({ status })
    .eq("id", id)
    .eq("addressee_id", user.id)

  if (error) {
    console.error("Update friendship error:", error)
    return NextResponse.json({ error: "Failed to update friend request" }, { status: 500 })
  }
  return NextResponse.json({ success: true })
}

export async function DELETE(req: Request) {
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { searchParams } = new URL(req.url)
  const id = searchParams.get('id')
  
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 })

  // Verify the friendship belongs to the requesting user
  const { data: friendship, error: fetchErr } = await supabase
    .from("friendships")
    .select("requester_id, addressee_id")
    .eq("id", id)
    .single()

  if (fetchErr || !friendship) {
    return NextResponse.json({ error: "Friendship not found" }, { status: 404 })
  }

  if (friendship.requester_id !== user.id && friendship.addressee_id !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const { error } = await supabase
    .from("friendships")
    .delete()
    .eq("id", id)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ success: true })
}
