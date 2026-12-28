import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { z } from "zod"
import { parseJsonBody } from "@/lib/validations/api"

const pushSubscriptionSchema = z.object({
  endpoint: z.string().url().refine((u) => u.startsWith("https://"), "Endpoint must use HTTPS"),
  expirationTime: z.number().nullable().optional(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
})

export async function POST(req: Request) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const jsonResult = await parseJsonBody(req)
    if (!jsonResult.ok) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
    }

    const parsed = pushSubscriptionSchema.safeParse(jsonResult.data)
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid push subscription payload" }, { status: 400 })
    }

    const subscription = parsed.data

    // Upsert the push subscription
    // The schema specifies user_id is UNIQUE.
    const { error } = await supabase
      .from('push_subscriptions')
      .upsert({
        user_id: user.id,
        subscription
      }, { onConflict: 'user_id' })

    if (error) throw error

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Error saving push subscription:', error)
    return NextResponse.json({ error: "Failed to save push subscription" }, { status: 500 })
  }
}
