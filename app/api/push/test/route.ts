import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { sendPushNotification } from "@/lib/push/vapid"
import { rateLimit } from "@/lib/security/rateLimiter"

export async function POST() {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const rateLimitResult = await rateLimit({
      userId: user.id,
      endpoint: '/api/push/test',
      limit: 5,
      windowMs: 60000,
    })
    if (!rateLimitResult.success) {
      return NextResponse.json({ error: "Too many test notifications. Please wait a minute." }, { status: 429 })
    }

    const { data: subData, error: subError } = await supabase
      .from('push_subscriptions')
      .select('subscription')
      .eq('user_id', user.id)
      .single()

    if (subError || !subData) {
      return NextResponse.json({ error: "No push subscription found" }, { status: 404 })
    }

    const payload = {
      title: "Test Notification",
      body: "Push notifications are working perfectly! 🎉",
      icon: "/icon-192x192.png",
      data: { url: "/dashboard" }
    }

    await sendPushNotification(subData.subscription, payload)

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Error sending test push:', error)
    return NextResponse.json({ error: "Failed to send test push notification" }, { status: 500 })
  }
}
