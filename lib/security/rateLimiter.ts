import { createClient, type SupabaseClient } from '@supabase/supabase-js'

interface RateLimitOptions {
  ipAddress?: string
  userId?: string
  endpoint: string
  limit?: number
  windowMs?: number
  failOpen?: boolean
}

let cachedAdminClient: SupabaseClient | null = null

function getAdminClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceRoleKey) {
    return null
  }
  if (!cachedAdminClient) {
    cachedAdminClient = createClient(url, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    })
  }
  return cachedAdminClient
}

/**
 * Checks and logs requests to enforce rate-limiting using the database request_logs table.
 * Returns success=true if request is allowed, false if limit is exceeded (or on failure when failOpen is false).
 */
export async function rateLimit({
  ipAddress,
  userId,
  endpoint,
  limit = 10,
  windowMs = 60000,
  failOpen = true,
}: RateLimitOptions): Promise<{ success: boolean; count: number }> {
  if (!endpoint || limit < 0 || windowMs <= 0) {
    console.warn('rateLimit called with invalid options')
    return { success: failOpen, count: 0 }
  }

  const supabase = getAdminClient()
  if (!supabase) {
    console.error('Rate limiter misconfigured: missing Supabase environment variables')
    return { success: failOpen, count: 0 }
  }

  const since = new Date(Date.now() - windowMs).toISOString()

  try {
    let query = supabase
      .from('request_logs')
      .select('*', { count: 'exact', head: true })
      .eq('endpoint', endpoint)
      .gte('created_at', since)

    if (userId) {
      query = query.eq('user_id', userId)
    } else if (ipAddress) {
      query = query.eq('ip_address', ipAddress)
    } else {
      console.warn(`rateLimit called with neither ipAddress nor userId for endpoint ${endpoint}`)
      return { success: failOpen, count: 0 }
    }

    const { count, error } = await query
    if (error) {
      console.error(`Database error during rate limit check for ${endpoint} (code: ${error.code ?? 'unknown'})`)
      return { success: failOpen, count: 0 }
    }

    const currentCount = count ?? 0

    if (currentCount >= limit) {
      return { success: false, count: currentCount }
    }

    // Insert log to record this request
    const { error: insertError } = await supabase
      .from('request_logs')
      .insert({
        ip_address: ipAddress || null,
        user_id: userId || null,
        endpoint,
      })

    if (insertError) {
      console.error(`Database error recording rate limit log for ${endpoint} (code: ${insertError.code ?? 'unknown'})`)
      return { success: failOpen, count: currentCount }
    }

    return { success: true, count: currentCount + 1 }
  } catch {
    console.error(`Unexpected error during rate limit check for ${endpoint}`)
    return { success: failOpen, count: 0 }
  }
}
