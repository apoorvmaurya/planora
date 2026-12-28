import { NextResponse } from "next/server"
import { createClient as createServerClient } from "@/lib/supabase/server"
import { createClient as createAdminClient } from "@supabase/supabase-js"
import { z } from "zod"
import { rateLimit } from "@/lib/security/rateLimiter"
import { parseJsonBody } from "@/lib/validations/api"

const inviteSchema = z.object({
  email: z.string().email("Invalid email address"),
})

export async function POST(req: Request) {
  try {
    const supabase = await createServerClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const rateLimitRes = await rateLimit({
      userId: user.id,
      endpoint: '/api/invite',
      limit: 10,
      windowMs: 60000
    })
    if (!rateLimitRes.success) {
      return NextResponse.json({ error: "Rate limit exceeded. Please wait before sending more invites." }, { status: 429 })
    }

    const jsonResult = await parseJsonBody(req)
    if (!jsonResult.ok) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
    }

    const parsed = inviteSchema.safeParse(jsonResult.data)
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid email" }, { status: 400 })
    }

    const { email } = parsed.data

    const supabaseAdmin = createAdminClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    )

    const { data, error } = await supabaseAdmin.auth.admin.inviteUserByEmail(email, {
      redirectTo: `${process.env.NEXT_PUBLIC_APP_URL || 'https://planora-plum-beta.vercel.app'}/auth/callback?next=/onboarding`
    })

    if (error) {
      console.error("Invite user error:", error)
      return NextResponse.json({ error: "Failed to send invitation" }, { status: 400 })
    }
    return NextResponse.json({ success: true, data })
  } catch (err) {
    console.error("Invite route error:", err)
    return NextResponse.json({ error: "Failed to send invitation" }, { status: 500 })
  }
}
