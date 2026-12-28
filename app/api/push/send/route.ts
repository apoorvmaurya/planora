import crypto from "crypto"
import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { sendPushNotification } from "@/lib/push/vapid"
import { parseJsonBody } from "@/lib/validations/api"

function safeBearerMatch(authHeader: string | null, secret: string | undefined): boolean {
  if (!authHeader || !secret) return false
  const expected = `Bearer ${secret}`
  const a = Buffer.from(authHeader)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get("Authorization")
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!safeBearerMatch(authHeader, serviceRoleKey)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const jsonResult = await parseJsonBody(req)
    if (!jsonResult.ok || typeof jsonResult.data !== "object" || jsonResult.data === null) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
    }

    const { userIds, title, body, url } = jsonResult.data as {
      userIds?: unknown
      title?: unknown
      body?: unknown
      url?: unknown
    }
    if (
      !Array.isArray(userIds) ||
      userIds.length === 0 ||
      typeof title !== "string" ||
      !title.trim() ||
      typeof body !== "string" ||
      !body.trim()
    ) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 })
    }

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      serviceRoleKey!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    )

    const { data: subscriptions, error } = await supabaseAdmin
      .from('push_subscriptions')
      .select('*')
      .in('user_id', userIds)

    if (error) {
      console.error("Error fetching subscriptions:", error)
      return NextResponse.json({ error: "Failed to fetch push subscriptions" }, { status: 500 })
    }

    if (!subscriptions || subscriptions.length === 0) {
      return NextResponse.json({ success: true, message: "No push subscriptions found for target users" })
    }

    const payload = {
      title,
      body,
      icon: "/icon-192x192.png",
      data: { url: typeof url === "string" && url.startsWith("/") ? url : "/dashboard" }
    }

    const pushPromises = subscriptions.map(sub =>
      sendPushNotification(sub.subscription, payload)
        .catch(err => console.error(`Failed to push to user ${sub.user_id}:`, err))
    )

    await Promise.allSettled(pushPromises)

    return NextResponse.json({ success: true, sentCount: subscriptions.length })
  } catch (error) {
    console.error('Error sending push:', error)
    return NextResponse.json({ error: "Failed to send push notifications" }, { status: 500 })
  }
}
