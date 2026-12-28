import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { groupCreateBodySchema, parseJsonBody } from "@/lib/validations/api"

export async function GET() {
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  // Fetch groups where user is a member
  const { data, error } = await supabase
    .from("group_members")
    .select(`
      group_id,
      groups:groups(*, group_members(user_id, user:profiles(full_name, avatar_url)))
    `)
    .eq('user_id', user.id)

  if (error) {
    console.error("Fetch groups error:", error)
    return NextResponse.json({ error: "Failed to load groups" }, { status: 500 })
  }

  const groups = data?.map((row: any) => row.groups).filter(Boolean) || []
  return NextResponse.json(groups)
}

export async function POST(req: Request) {
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const jsonResult = await parseJsonBody(req)
  if (!jsonResult.ok) {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const parsed = groupCreateBodySchema.safeParse(jsonResult.data)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid group payload" },
      { status: 400 }
    )
  }

  const { name, description, cover_image_url, member_ids } = parsed.data

  // 1. Create the group
  const { data: group, error: groupError } = await supabase
    .from("groups")
    .insert({
      name,
      description: description ?? null,
      cover_image_url: cover_image_url ?? null,
      created_by: user.id
    })
    .select()
    .single()

  if (groupError || !group) {
    console.error("Create group error:", groupError)
    return NextResponse.json({ error: "Failed to create group" }, { status: 500 })
  }

  // 2. Insert creator as 'admin' first so is_group_admin() RLS sees it for subsequent member inserts
  const { error: creatorError } = await supabase
    .from("group_members")
    .insert({ group_id: group.id, user_id: user.id, role: 'admin' })

  if (creatorError) {
    console.error("Add group creator error:", creatorError)
    return NextResponse.json({ error: "Failed to initialize group membership" }, { status: 500 })
  }

  // 3. Add any additional invited members as 'member'
  if (Array.isArray(member_ids) && member_ids.length > 0) {
    const uniqueOtherIds = [...new Set(member_ids.filter((id) => id !== user.id))]
    if (uniqueOtherIds.length > 0) {
      const otherMembers = uniqueOtherIds.map((memberId) => ({
        group_id: group.id,
        user_id: memberId,
        role: 'member' as const,
      }))

      const { error: membersError } = await supabase
        .from("group_members")
        .insert(otherMembers)

      if (membersError) {
        console.error("Add group members error:", membersError)
        return NextResponse.json({ error: "Group created, but failed to add some members" }, { status: 500 })
      }
    }
  }

  return NextResponse.json(group)
}
