import { NextResponse } from "next/server"
import { createClient as createAdminClient } from "@supabase/supabase-js"
import { createClient } from "@/lib/supabase/server"
import { rateLimit } from "@/lib/security/rateLimiter"
import { groupJoinSchema, parseJsonBody } from "@/lib/validations/api"

function getAdminClient() {
  return createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

export async function POST(req: Request) {
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const rateLimitResult = await rateLimit({
    userId: user.id,
    endpoint: "/api/groups/join",
    limit: 10,
    windowMs: 60000,
  })
  if (!rateLimitResult.success) {
    return NextResponse.json(
      { error: "Too many join attempts. Please wait a minute and try again." },
      { status: 429 }
    )
  }

  const jsonResult = await parseJsonBody(req)
  if (!jsonResult.ok) {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const parsed = groupJoinSchema.safeParse(jsonResult.data)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invite code is required" },
      { status: 400 }
    )
  }

  const inviteCode = (parsed.data.invite_code ?? parsed.data.code)!.trim()

  // Use service-role client after verifying authentication, because groups SELECT RLS
  // hides groups from non-members looking them up by invite_code.
  const adminSupabase = getAdminClient()

  // Find the group by invite code
  const { data: group, error: groupError } = await adminSupabase
    .from("groups")
    .select("id, name")
    .eq("invite_code", inviteCode)
    .maybeSingle()

  if (groupError || !group) {
    return NextResponse.json({ error: "Invalid or expired invite link" }, { status: 404 })
  }

  // Check if user is already a member
  const { data: existing } = await adminSupabase
    .from("group_members")
    .select("id")
    .eq("group_id", group.id)
    .eq("user_id", user.id)
    .maybeSingle()

  if (existing) {
    return NextResponse.json({ error: "You are already a member of this group", groupId: group.id }, { status: 409 })
  }

  // Always insert caller as 'member' (never 'admin')
  const { error: joinError } = await adminSupabase
    .from("group_members")
    .insert({ group_id: group.id, user_id: user.id, role: "member" })

  if (joinError) {
    console.error("Group join error:", joinError)
    return NextResponse.json({ error: "Failed to join group" }, { status: 500 })
  }

  return NextResponse.json({ success: true, groupId: group.id, groupName: group.name })
}
