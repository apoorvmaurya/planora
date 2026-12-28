import crypto from "crypto"
import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ groupId: string }> }
) {
  try {
    const { groupId } = await params
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()

    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    // Verify caller is a group admin
    const { data: member, error: memberError } = await supabase
      .from("group_members")
      .select("role")
      .eq("group_id", groupId)
      .eq("user_id", user.id)
      .maybeSingle()

    if (memberError || !member || member.role !== "admin") {
      return NextResponse.json(
        { error: "Only group admins can regenerate invite links" },
        { status: 403 }
      )
    }

    const newInviteCode = crypto.randomBytes(6).toString("base64url").slice(0, 8)

    const { data: updatedGroup, error: updateError } = await supabase
      .from("groups")
      .update({ invite_code: newInviteCode })
      .eq("id", groupId)
      .select("id, invite_code")
      .single()

    if (updateError || !updatedGroup) {
      console.error("Failed to regenerate invite code:", updateError)
      return NextResponse.json(
        { error: "Failed to regenerate invite code" },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      invite_code: updatedGroup.invite_code,
    })
  } catch (err) {
    console.error("Regenerate invite error:", err)
    return NextResponse.json(
      { error: "Failed to regenerate invite code" },
      { status: 500 }
    )
  }
}
