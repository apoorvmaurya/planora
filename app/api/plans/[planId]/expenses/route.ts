import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { getPlanAccess } from "@/lib/security/access"
import { expenseCreateSchema, parseJsonBody } from "@/lib/validations/api"

export async function GET(request: Request, { params }: { params: Promise<{ planId: string }> }) {
  const { planId } = await params;
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { isAuthorized } = await getPlanAccess(supabase, planId, user.id)
  if (!isAuthorized) return NextResponse.json({ error: "Access denied" }, { status: 403 })

  const { data, error } = await supabase
    .from('plan_expenses')
    .select(`
      *,
      payer:profiles!plan_expenses_paid_by_fkey(id, full_name, avatar_url)
    `)
    .eq('plan_id', planId)
    .order('created_at', { ascending: false })

  if (error) {
    console.error("Fetch expenses error:", error)
    return NextResponse.json({ error: "Failed to load expenses" }, { status: 500 })
  }
  return NextResponse.json({ expenses: data })
}

export async function POST(request: Request, { params }: { params: Promise<{ planId: string }> }) {
  const { planId } = await params;
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { isAuthorized } = await getPlanAccess(supabase, planId, user.id)
  if (!isAuthorized) return NextResponse.json({ error: "Access denied" }, { status: 403 })

  try {
    const jsonResult = await parseJsonBody(request)
    if (!jsonResult.ok) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
    }

    const parsed = expenseCreateSchema.safeParse(jsonResult.data)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid expense payload" },
        { status: 400 }
      )
    }

    const { title, amount, paid_by, split_type, split_details } = parsed.data

    const { data, error } = await supabase
      .from('plan_expenses')
      .insert({
        plan_id: planId,
        title,
        amount,
        paid_by,
        split_type,
        split_details: split_details ?? null,
      })
      .select()
      .single()

    if (error) throw error

    return NextResponse.json({ expense: data })
  } catch (err) {
    console.error("Create expense error:", err)
    return NextResponse.json({ error: "Failed to create expense" }, { status: 500 })
  }
}
