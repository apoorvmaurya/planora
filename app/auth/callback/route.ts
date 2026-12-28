import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const rawNext = searchParams.get('next') ?? '/dashboard'
  const isSafeRelativePath =
    /^\/(?!\/|\\)/.test(rawNext) && !/[\r\n]/.test(rawNext)
  let next = '/dashboard'
  if (isSafeRelativePath) {
    try {
      const resolved = new URL(rawNext, origin)
      if (resolved.origin === origin) {
        next = `${resolved.pathname}${resolved.search}${resolved.hash}`
      }
    } catch {
      next = '/dashboard'
    }
  }

  if (code) {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      return NextResponse.redirect(`${origin}${next}`)
    }
  }

  // return the user to an error page with instructions
  return NextResponse.redirect(`${origin}/login?error=auth-callback-failed`)
}
