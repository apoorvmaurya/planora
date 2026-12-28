import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { groupMemberAddSchema, parseJsonBody } from "@/lib/validations/api"

export async function POST(req: Request, { params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await params
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const jsonResult = await parseJsonBody(req)
  if (!jsonResult.ok) {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const parsed = groupMemberAddSchema.safeParse(jsonResult.data)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid member payload" },
      { status: 400 }
    )
  }

  const { user_id, role } = parsed.data

  // Ensure current user is an admin
  const { data: currentMember } = await supabase
    .from("group_members")
    .select('role')
    .eq('group_id', groupId)
    .eq('user_id', user.id)
    .maybeSingle()

  if (!currentMember || currentMember.role !== 'admin') {
    return NextResponse.json({ error: "Only admins can add members" }, { status: 403 })
  }

  // Add the new member
  const { data, error } = await supabase
    .from("group_members")
    .insert({ group_id: groupId, user_id, role })
    .select()
    .single()

  if (error) {
    console.error("Add member error:", error)
    return NextResponse.json({ error: "Failed to add member" }, { status: 500 })
  }
  return NextResponse.json(data)
}

export async function DELETE(req: Request, { params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await params
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { searchParams } = new URL(req.url)
  const targetUserId = searchParams.get('userId')

  if (!targetUserId) return NextResponse.json({ error: "userId is required" }, { status: 400 })

  if (targetUserId !== user.id) {
    // Current user is kicking someone else. Must be admin.
    const { data: currentMember } = await supabase
      .from("group_members")
      .select('role')
      .eq('group_id', groupId)
      .eq('user_id', user.id)
      .maybeSingle()

    if (!currentMember || currentMember.role !== 'admin') {
      return NextResponse.json({ error: "Only admins can remove other members" }, { status: 403 })
    }
  }

  // Prevent removing the last admin from the group
  const { data: targetMember } = await supabase
    .from("group_members")
    .select('role')
    .eq('group_id', groupId)
    .eq('user_id', targetUserId)
    .maybeSingle()

  if (!targetMember) {
    return NextResponse.json({ error: "Member not found" }, { status: 404 })
  }

  if (targetMember.role === 'admin') {
    const { count: adminCount } = await supabase
      .from("group_members")
      .select('*', { count: 'exact', head: true })
      .eq('group_id', groupId)
      .eq('role', 'admin')

    if ((adminCount ?? 0) <= 1) {
      return NextResponse.json(
        { error: "Cannot remove the last admin from the group" },
        { status: 400 }
      )
    }
  }

  // Remove the member
  const { error } = await supabase
    .from("group_members")
    .delete()
    .eq('group_id', groupId)
    .eq('user_id', targetUserId)

  if (error) {
    console.error("Remove member error:", error)
    return NextResponse.json({ error: "Failed to remove member" }, { status: 500 })
  }
  return NextResponse.json({ success: true })
}
