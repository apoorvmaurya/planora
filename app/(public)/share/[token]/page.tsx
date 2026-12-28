import React from "react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { createClient } from "@supabase/supabase-js"
import { Sparkles, Heart, MapPin, CalendarDays, ArrowLeft } from "lucide-react"
import { PublicShareHeader } from "@/components/shared/PublicShareHeader"
import { Button } from "@/components/ui/button"

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceKey) {
    return null
  }
  return createClient(url, serviceKey)
}

interface SharedMemoryRow {
  id: string
  photo_url: string
  caption: string | null
  created_at: string
  user: { full_name?: string | null; avatar_url?: string | null } | null
  memory_likes?: Array<{ count?: number }> | null
}

export default async function PublicSharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params

  if (!UUID_REGEX.test(token)) {
    notFound()
  }

  const supabase = getAdminClient()
  if (!supabase) {
    notFound()
  }

  // 1. Fetch Plan by token
  const { data: plan, error: planError } = await supabase
    .from("plans")
    .select("id, destination_name, start_date, end_date, recap_text, group:groups(name)")
    .eq("share_token", token)
    .single()

  if (planError || !plan) {
    notFound()
  }

  // 2. Fetch Memories for this plan (aggregate like counts without exposing user_id UUIDs)
  const { data: rawMemories } = await supabase
    .from("trip_memories")
    .select(`
      id,
      photo_url,
      caption,
      created_at,
      user:profiles(full_name, avatar_url),
      memory_likes(count)
    `)
    .eq("plan_id", plan.id)
    .order("created_at", { ascending: false })

  const memories = ((rawMemories as unknown as SharedMemoryRow[]) || []).map((memory) => ({
    id: memory.id,
    photo_url: memory.photo_url,
    caption: memory.caption,
    userName: memory.user?.full_name || "Traveler",
    userAvatar: memory.user?.avatar_url || null,
    likeCount: Number(memory.memory_likes?.[0]?.count ?? 0),
  }))

  const groupName = (plan.group as { name?: string } | null)?.name || "Friends"
  const formatDate = (dateStr: string) =>
    new Date(dateStr).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })

  return (
    <div className="premium-page-root">
      {/* Header */}
      <PublicShareHeader />

      <main className="max-w-6xl mx-auto px-4 pt-28 pb-24 space-y-12">
        {/* Trip Hero */}
        <div className="text-center max-w-2xl mx-auto space-y-4">
          <h1 className="text-4xl md:text-5xl font-bold">
            {plan.destination_name}
          </h1>
          <div className="flex flex-wrap items-center justify-center gap-4 text-muted-foreground font-medium">
            <span className="flex items-center gap-1.5"><MapPin className="w-4 h-4" aria-hidden="true" /> {groupName}</span>
            <span aria-hidden="true">•</span>
            <span className="flex items-center gap-1.5"><CalendarDays className="w-4 h-4" aria-hidden="true" /> {formatDate(plan.start_date)} - {formatDate(plan.end_date)}</span>
          </div>
        </div>

        {/* AI Recap */}
        {plan.recap_text && (
          <section className="bg-card text-card-foreground rounded-3xl p-6 sm:p-8 border border-border shadow-sm dark:shadow-none relative overflow-hidden max-w-3xl mx-auto transition-colors duration-500">
            <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-[#16795A]" />
            <div className="flex gap-4 items-start">
              <div className="bg-teal-50 dark:bg-teal-950/30 p-3 rounded-2xl text-[#16795A] shrink-0 hidden sm:block">
                <Sparkles className="w-6 h-6" aria-hidden="true" />
              </div>
              <div>
                <h2 className="font-bold text-lg mb-2">Trip Recap</h2>
                <p className="text-muted-foreground leading-relaxed whitespace-pre-wrap">{plan.recap_text}</p>
              </div>
            </div>
          </section>
        )}

        {/* Photo Grid */}
        <section>
          <h2 className="text-2xl font-bold mb-6 text-center">Shared Memories</h2>
          
          {memories.length === 0 ? (
            <div className="text-center py-20 bg-card text-muted-foreground rounded-3xl border border-border transition-colors duration-500">
              <p>No photos have been shared for this trip yet.</p>
            </div>
          ) : (
            <div className="columns-1 sm:columns-2 lg:columns-3 xl:columns-4 gap-6 space-y-6">
              {memories.map((memory) => {
                const gradients = [
                  "from-indigo-500 to-purple-600",
                  "from-teal-400 to-emerald-600",
                  "from-blue-500 to-cyan-600",
                  "from-orange-400 to-rose-600",
                ]
                let h = 0
                for (let i = 0; i < memory.userName.length; i++) {
                  h = memory.userName.charCodeAt(i) + ((h << 5) - h)
                }
                const avatarGradient = gradients[Math.abs(h) % gradients.length]

                return (
                  <article key={memory.id} className="break-inside-avoid bg-card text-card-foreground rounded-3xl shadow-sm dark:shadow-none border border-border overflow-hidden transition-colors duration-500 group">
                    <div className="relative">
                      <img src={memory.photo_url} alt={memory.caption || "Trip memory"} className="w-full object-cover" />
                      {memory.likeCount > 0 && (
                        <div className="absolute top-4 right-4 bg-background/90 dark:bg-slate-900/90 backdrop-blur-md px-3 py-1.5 rounded-full flex items-center gap-1.5 shadow-sm border border-border">
                          <Heart className="w-4 h-4 text-red-500 fill-current" aria-hidden="true" />
                          <span className="text-sm font-semibold">{memory.likeCount}</span>
                        </div>
                      )}
                    </div>
                    
                    <div className="p-4">
                      {memory.caption && (
                        <p className="text-foreground/90 text-sm mb-3">{memory.caption}</p>
                      )}
                      <div className="flex items-center gap-2">
                        {memory.userAvatar ? (
                          <img 
                            src={memory.userAvatar} 
                            className="w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 object-cover"
                            alt="" 
                          />
                        ) : (
                          <div className={`w-6 h-6 rounded-full bg-gradient-to-br ${avatarGradient} flex items-center justify-center text-[8px] font-black text-white uppercase select-none`}>
                            {memory.userName.charAt(0) || "U"}
                          </div>
                        )}
                        <span className="text-xs font-medium text-muted-foreground">{memory.userName}</span>
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>

        {/* Footer CTA back to Planora */}
        <section className="pt-8 border-t border-border flex flex-col sm:flex-row items-center justify-between gap-4">
          <Link href="/" className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Back to Planora
          </Link>
          <div className="flex items-center gap-3">
            <Link href="/demo">
              <Button variant="outline" size="sm" className="rounded-xl font-semibold">
                Try Interactive Demo
              </Button>
            </Link>
            <Link href="/signup">
              <Button size="sm" className="bg-[#16795A] hover:bg-[#115E46] text-white rounded-xl font-bold">
                Plan Your Own Trip
              </Button>
            </Link>
          </div>
        </section>
      </main>
    </div>
  )
}
