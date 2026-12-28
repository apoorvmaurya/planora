import { NextResponse } from "next/server"
import { autocomplete } from "@/lib/locationiq/geocode"
import { rateLimit } from "@/lib/security/rateLimiter"

export async function GET(req: Request) {
  const ipAddress = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  
  const rateLimitRes = await rateLimit({
    ipAddress,
    endpoint: '/api/autocomplete',
    limit: 60,
    windowMs: 60000
  })

  if (!rateLimitRes.success) {
    return NextResponse.json({ error: "Too many autocomplete requests. Please slow down." }, { status: 429 })
  }

  const { searchParams } = new URL(req.url)
  const q = (searchParams.get('q') || "").trim()

  if (q.length < 2) {
    return NextResponse.json([])
  }

  if (q.length > 120) {
    return NextResponse.json({ error: "Query must be 120 characters or fewer." }, { status: 400 })
  }

  try {
    const results = await autocomplete(q)
    return NextResponse.json(results)
  } catch (err) {
    console.error("[Autocomplete Proxy] Request failed:", err)
    return NextResponse.json({ error: "Failed to fetch autocomplete suggestions" }, { status: 500 })
  }
}
