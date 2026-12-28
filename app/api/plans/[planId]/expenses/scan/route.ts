import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { getPlanAccess } from "@/lib/security/access"

export const maxDuration = 30

const MAX_RECEIPT_BYTES = 5 * 1024 * 1024 // 5 MB
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
])

export async function POST(
  req: Request,
  { params }: { params: Promise<{ planId: string }> }
) {
  const { planId } = await params

  try {
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    // Verify user is in the group/trip using centralized plan access checker
    const { isAuthorized, plan } = await getPlanAccess(supabase, planId, user.id)

    if (!plan) {
      return NextResponse.json({ error: "Plan not found" }, { status: 404 })
    }

    if (!isAuthorized) {
      return NextResponse.json({ error: "Unauthorized access to plan expenses" }, { status: 403 })
    }

    // Parse and validate uploaded image before returning 501
    let formData: FormData
    try {
      formData = await req.formData()
    } catch {
      return NextResponse.json({ error: "Invalid multipart form data" }, { status: 400 })
    }

    const file = formData.get("file")
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No file provided" }, { status: 400 })
    }

    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      return NextResponse.json(
        { error: "Unsupported file type. Please upload a JPEG, PNG, WebP, or HEIC image." },
        { status: 400 }
      )
    }

    if (file.size > MAX_RECEIPT_BYTES) {
      return NextResponse.json(
        { error: "Receipt image must be 5 MB or smaller." },
        { status: 400 }
      )
    }

    return NextResponse.json(
      {
        error:
          "Receipt OCR scanning is temporarily unavailable while a vision-capable model is being enabled. Please enter expense details manually.",
      },
      { status: 501 }
    )
  } catch (error) {
    console.error("AI OCR Receipt scanning error:", error)
    return NextResponse.json({ error: "Failed to process receipt upload" }, { status: 500 })
  }
}
