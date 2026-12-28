"use client"

import React, { useState, useEffect, useCallback } from "react"
import { motion } from "framer-motion"
import { ArrowLeft, Search, Calendar, Clock, BookOpen, Sparkles, Send, User } from "lucide-react"
import Link from "next/link"
import { Footer } from "@/components/layout/Footer"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

interface BlogPost {
  slug: string
  title: string
  excerpt: string
  category: string
  date: string
  readTime: string
  gradient: string
  author: string
  body: string[]
}

const CATEGORIES = ["All", "Travel Guides", "Planning Tips", "AI & Tech", "Stories"]

const BLOG_POSTS: BlogPost[] = [
  {
    slug: "plan-group-trip-without-losing-friends",
    title: "How to Plan a Group Trip Without Losing Your Friends",
    excerpt: "Group planning is notoriously chaotic. Learn the 5 structural rules we used to transition from messy spreadsheets to successful boarding passes.",
    category: "Planning Tips",
    date: "May 28, 2026",
    readTime: "6 min read",
    gradient: "from-teal-400 to-emerald-600",
    author: "Apoorv Maurya",
    body: [
      "Every group trip starts with huge enthusiasm and dies quietly in a 200-message chat thread. The fix isn't nagging louder — it's separating ideation from commitment.",
      "Lock a shared budget ceiling and date window first, collect activity proposals in one ranked list, let everyone upvote or veto asynchronously, and assign clear deadlines before prices spike.",
      "With Planora, those rules live inside the workspace: every proposal gets voted on, expenses stay transparent as bookings roll in, and momentum nudges keep the crew moving toward takeoff."
    ]
  },
  {
    slug: "ai-reshaping-itinerary-planning-2026",
    title: "How AI is Reshaping Itinerary Planning in 2026",
    excerpt: "Generative AI is no longer a gimmick for travelers. Explore how natural language models are crafting hyper-personalized city walks in seconds.",
    category: "AI & Tech",
    date: "May 20, 2026",
    readTime: "5 min read",
    gradient: "from-blue-400 to-indigo-600",
    author: "PlaBot AI Team",
    body: [
      "Early AI travel planners dumped generic top-10 lists onto a blank screen. Modern tool-calling assistants work alongside your actual schedule, budget, and group preferences.",
      "Instead of copying suggestions back and forth, travelers can ask for a rainy-day swap, rebalance a packed morning, or reorder stops geographically in one conversation.",
      "The best itineraries pair AI speed with human consensus — letting technology draft the skeleton while your crew votes on the soul of the trip."
    ]
  },
  {
    slug: "hidden-gems-south-goa",
    title: "10 Hidden Gems in South Goa You Should Pin on Your Map",
    excerpt: "Escape the commercial north. Discover serene white-sand beaches, colonial spice farms, and remote waterfalls that are perfect for groups.",
    category: "Travel Guides",
    date: "May 15, 2026",
    readTime: "8 min read",
    gradient: "from-[#16795A] to-teal-400",
    author: "Sarah Jenkins",
    body: [
      "South Goa moves at a slower, saltier rhythm. Start with early-morning kayaks along the Sal backwaters before the midday sun hits the shoreline.",
      "Spend an afternoon exploring heritage Portuguese bungalows, tasting small-batch fenny at local estates, and watching sunset from quieter coves like Kakolem and Cola Beach.",
      "Pin each stop on a shared day map so your scooters stay coordinated without losing the spontaneity that makes Goa unforgettable."
    ]
  },
  {
    slug: "group-chat-paradox",
    title: "The Group Chat Paradox: Why 78% of Travel Plans Die Early",
    excerpt: "We analyze the cognitive load of decision-making in group chats and share strategies on how to build momentum before excitement fades.",
    category: "Planning Tips",
    date: "May 08, 2026",
    readTime: "4 min read",
    gradient: "from-purple-500 to-fuchsia-600",
    author: "Dr. Elena Rostova",
    body: [
      "Linear chat apps are great for banter and terrible for logistics. Links get buried under memes, half-answers feel like non-committal noise, and planners burn out fast.",
      "Giving decisions a structured home — clear options, visible vote counts, and a concrete owner for each booking — dramatically lowers the friction to saying yes.",
      "Once a group clears its first two milestones (dates and anchor stay), follow-through climbs dramatically."
    ]
  },
  {
    slug: "packing-light-europe",
    title: "Packing Light for Collaborative Backpacking Across Europe",
    excerpt: "Sharing gear is the ultimate travel hack. Here is a definitive checklist of items your crew can split to keep bags light and airport transits swift.",
    category: "Travel Guides",
    date: "Apr 28, 2026",
    readTime: "7 min read",
    gradient: "from-rose-400 to-orange-500",
    author: "Alex Mercer",
    body: [
      "Four friends carrying four full-size power banks, four travel adapters, and four mini first-aid kits adds dead weight across cobblestone streets and regional trains.",
      "Split shared essentials before departure: one multi-port GaN charger, a compact clothing line, universal plug adapters, and a deck of cards go a long way inside a carry-on-only setup.",
      "Use your trip workspace to claim shared items early so nobody ends up buying duplicate umbrellas in Lisbon."
    ]
  },
  {
    slug: "offline-syncing-engineering",
    title: "Offline Syncing: Engineering Planora's Offline Mobile Support",
    excerpt: "An inside look at our IndexedDB and service worker synchronization layer that keeps plans accessible in remote valleys without network access.",
    category: "AI & Tech",
    date: "Apr 14, 2026",
    readTime: "9 min read",
    gradient: "from-cyan-500 to-blue-500",
    author: "Planora Dev",
    body: [
      "International data plans drop out precisely when you step off a train at dusk looking for your hostel check-in code.",
      "Planora mirrors active trip data into local IndexedDB storage with Dexie.js and pairs it with a service worker shell so schedules, notes, and addresses stay readable offline.",
      "When connectivity returns, queued edits reconcile cleanly with Supabase so your whole group stays on the same page."
    ]
  }
]

export default function BlogPage() {
  const [scrolled, setScrolled] = useState(false)
  const [selectedCategory, setSelectedCategory] = useState("All")
  const [searchQuery, setSearchQuery] = useState("")
  const [email, setEmail] = useState("")
  const [newsletterNotice, setNewsletterNotice] = useState<string | null>(null)
  const [selectedPost, setSelectedPost] = useState<BlogPost | null>(null)

  const handleScroll = useCallback(() => {
    setScrolled(window.scrollY > 20)
  }, [])

  useEffect(() => {
    window.addEventListener("scroll", handleScroll, { passive: true })
    return () => window.removeEventListener("scroll", handleScroll)
  }, [handleScroll])

  const handleSubscribe = (e: React.FormEvent) => {
    e.preventDefault()
    if (!email.trim() || !/\S+@\S+\.\S+/.test(email)) {
      toast.error("Please enter a valid email address")
      return
    }
    setNewsletterNotice(
      "Newsletter signup is coming soon — we didn't store or send your email yet. For early access updates, visit the Coming Soon page."
    )
    toast.info("Newsletter signup is coming soon.")
  }

  // Filter posts
  const filteredPosts = BLOG_POSTS.filter(post => {
    const matchesCategory = selectedCategory === "All" || post.category === selectedCategory
    const q = searchQuery.toLowerCase()
    const matchesSearch =
      post.title.toLowerCase().includes(q) ||
      post.excerpt.toLowerCase().includes(q)
    return matchesCategory && matchesSearch
  })

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors duration-500 overflow-x-hidden flex flex-col justify-between">
      {/* Background Fluid Bubbles */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden opacity-20 dark:opacity-30">
        <div className="glass-bubble bubble-anim-1 w-32 h-32 top-10 left-[10%]" />
        <div className="glass-bubble bubble-anim-2 w-24 h-24 bottom-40 right-[15%]" style={{ animationDelay: "-6s" }} />
        <div className="glass-bubble bubble-anim-3 w-40 h-40 top-1/2 left-[40%]" style={{ animationDelay: "-11s" }} />
      </div>

      {/* Floating Island Navbar */}
      <motion.nav
        initial={{ y: -100, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ type: "spring", stiffness: 260, damping: 20, delay: 0.1 }}
        className="fixed top-0 left-0 right-0 z-50 flex justify-center px-4 pt-4"
      >
        <motion.div
          animate={{ scale: scrolled ? 0.97 : 1 }}
          transition={{ duration: 0.3, ease: "easeOut" }}
          className={`w-full max-w-4xl rounded-full px-6 py-3 flex justify-between items-center ${
            scrolled ? "glass-nav-scrolled" : "glass-nav-unscrolled"
          }`}
        >
          <Link href="/" className="flex items-center gap-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors duration-200 group text-sm font-semibold">
            <ArrowLeft className="w-4 h-4 group-hover:-translate-x-1 transition-transform" />
            Back to Home
          </Link>
          <Link href="/" className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Plan<span className="text-[#16795A]">ora</span>
          </Link>
        </motion.div>
      </motion.nav>

      {/* Main Blog Hub */}
      <main className="z-10 flex-1 max-w-6xl mx-auto w-full px-6 pt-32 pb-24">
        
        {/* Header */}
        <section className="text-center max-w-2xl mx-auto mb-16 space-y-6">
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            className="inline-flex items-center gap-2 bg-[#16795A]/10 border border-[#16795A]/30 px-3 py-1 rounded-full text-xs font-bold tracking-wider text-[#16795A] uppercase"
          >
            <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
            Planora Chronicles
          </motion.div>
          <motion.h1
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="text-4xl sm:text-6xl font-extrabold tracking-tight text-slate-900 dark:text-white"
          >
            Stories & Guides
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="text-slate-500 dark:text-slate-400 text-lg leading-relaxed"
          >
            Expert advice, technical breakdowns, and planning hacks designed to turn group trips from wishlist dreams into bookings.
          </motion.p>
        </section>

        {/* Toolbar (Search & Category filter) */}
        <section className="space-y-6 mb-12">
          <div className="flex flex-col md:flex-row gap-4 items-center justify-between">
            {/* Category tabs */}
            <div className="flex flex-wrap gap-2 items-center justify-center">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={selectedCategory === cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-4 py-2 rounded-full text-xs sm:text-sm font-bold transition-all border cursor-pointer ${
                    selectedCategory === cat
                      ? "bg-[#16795A] border-[#16795A] text-white shadow shadow-[#16795A]/25"
                      : "bg-white/40 dark:bg-slate-900/30 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {/* Search Input */}
            <div className="relative w-full md:max-w-xs">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500" aria-hidden="true" />
              <input
                type="text"
                aria-label="Search articles"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search articles..."
                className="w-full pl-10 pr-4 py-2.5 rounded-full text-sm bg-white/40 dark:bg-slate-900/30 backdrop-blur-md border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-[#16795A] focus:ring-1 focus:ring-[#16795A] text-slate-900 dark:text-white transition-all duration-300"
              />
            </div>
          </div>
        </section>

        {/* Blog Post Grid */}
        <section className="mb-24">
          {filteredPosts.length === 0 ? (
            <div className="text-center py-20 bg-white/40 dark:bg-slate-900/20 backdrop-blur-md rounded-3xl border border-dashed border-slate-200 dark:border-slate-800">
              <p className="text-slate-500 dark:text-slate-400 font-semibold">No articles match your search parameters.</p>
              <button
                type="button"
                onClick={() => { setSearchQuery(""); setSelectedCategory("All"); }}
                className="text-xs font-bold text-[#16795A] uppercase tracking-wider mt-4 cursor-pointer"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
              {filteredPosts.map((post, i) => (
                <motion.article
                  key={post.slug}
                  initial={{ opacity: 0, scale: 0.95 }}
                  whileInView={{ opacity: 1, scale: 1 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.05 }}
                  whileHover={{ y: -6 }}
                  className="bg-white/70 dark:bg-slate-900/60 backdrop-blur-xl border border-slate-200/50 dark:border-slate-800/80 rounded-3xl overflow-hidden shadow-sm hover:shadow-xl transition-all duration-300 flex flex-col group"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedPost(post)}
                    className="flex flex-col flex-1 text-left w-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16795A] rounded-3xl overflow-hidden"
                  >
                    <div className={`h-40 w-full bg-gradient-to-tr ${post.gradient} relative p-6 flex flex-col justify-between`}>
                      <span className="bg-white/20 backdrop-blur-md text-white text-[10px] font-bold tracking-widest uppercase px-2.5 py-1 rounded-md w-fit border border-white/20">
                        {post.category}
                      </span>
                      <div className="absolute top-4 right-4 opacity-10 group-hover:opacity-20 transition-opacity">
                        <Sparkles className="w-16 h-16 text-white" aria-hidden="true" />
                      </div>
                    </div>

                    <div className="p-6 flex-1 flex flex-col justify-between space-y-4 w-full">
                      <div className="space-y-2">
                        <h2 className="font-bold text-lg leading-snug text-slate-900 dark:text-white group-hover:text-[#16795A] dark:group-hover:text-teal-400 transition-colors duration-300">
                          {post.title}
                        </h2>
                        <p className="text-sm text-slate-500 dark:text-slate-400 line-clamp-3 leading-relaxed">
                          {post.excerpt}
                        </p>
                      </div>

                      <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-semibold transition-colors duration-500">
                        <span className="flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5" aria-hidden="true" /> {post.date}</span>
                        <span className="flex items-center gap-1.5"><Clock className="w-3.5 h-3.5" aria-hidden="true" /> {post.readTime}</span>
                      </div>
                    </div>
                  </button>
                </motion.article>
              ))}
            </div>
          )}
        </section>

        {/* Newsletter Signup Form */}
        <section className="bg-slate-900 dark:bg-slate-950 text-white rounded-3xl p-8 sm:p-12 relative overflow-hidden shadow-2xl border border-slate-800/20 dark:border-slate-800/80">
          <div className="absolute inset-0 bg-gradient-to-br from-[#16795A]/20 to-transparent pointer-events-none" />
          <div className="relative z-10 max-w-2xl mx-auto text-center space-y-6">
            <h2 className="text-2xl sm:text-4xl font-bold tracking-tight">Stay updated with Planora</h2>
            <p className="text-slate-400 text-sm sm:text-base leading-relaxed">
              Our editorial newsletter is launching soon. Enter your email to check status or head to our waitlist for early release updates.
            </p>
            <form onSubmit={handleSubscribe} className="flex flex-col sm:flex-row gap-3 max-w-md mx-auto">
              <input
                type="email"
                aria-label="Email address for newsletter updates"
                required
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value)
                  if (newsletterNotice) setNewsletterNotice(null)
                }}
                placeholder="Enter your email"
                className="flex-1 bg-slate-950/80 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#16795A] focus:ring-1 focus:ring-[#16795A] transition-all"
              />
              <Button
                type="submit"
                className="bg-[#16795A] hover:bg-[#115E46] text-white font-bold h-12 rounded-xl px-6 flex items-center justify-center gap-2 cursor-pointer shadow-md shadow-[#16795A]/20 shrink-0"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                Notify Me
              </Button>
            </form>
            {newsletterNotice ? (
              <p
                role="status"
                className="text-xs sm:text-sm text-amber-300 bg-amber-950/40 border border-amber-500/30 rounded-xl px-4 py-3 max-w-md mx-auto leading-relaxed"
              >
                {newsletterNotice}{" "}
                <Link href="/coming-soon" className="underline font-semibold text-white hover:text-teal-300">
                  Go to Coming Soon
                </Link>
              </p>
            ) : (
              <p className="text-xs text-slate-400">
                Newsletter subscriptions are coming soon. No emails are stored from this form yet.
              </p>
            )}
          </div>
        </section>

      </main>

      {/* Article Preview Dialog */}
      <Dialog open={!!selectedPost} onOpenChange={(open) => { if (!open) setSelectedPost(null) }}>
        <DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto rounded-2xl p-6 gap-5">
          {selectedPost && (
            <>
              <div className={`-mx-6 -mt-6 p-6 bg-gradient-to-tr ${selectedPost.gradient} text-white rounded-t-2xl space-y-3`}>
                <span className="inline-block bg-white/20 backdrop-blur-md text-[10px] font-bold tracking-widest uppercase px-2.5 py-1 rounded-md border border-white/20">
                  {selectedPost.category}
                </span>
                <DialogHeader className="text-left">
                  <DialogTitle className="text-xl sm:text-2xl font-extrabold text-white leading-snug pr-8">
                    {selectedPost.title}
                  </DialogTitle>
                  <DialogDescription className="text-white/90 text-xs sm:text-sm flex flex-wrap items-center gap-3 pt-1">
                    <span className="inline-flex items-center gap-1"><User className="w-3.5 h-3.5" aria-hidden="true" /> {selectedPost.author}</span>
                    <span className="inline-flex items-center gap-1"><Calendar className="w-3.5 h-3.5" aria-hidden="true" /> {selectedPost.date}</span>
                    <span className="inline-flex items-center gap-1"><Clock className="w-3.5 h-3.5" aria-hidden="true" /> {selectedPost.readTime}</span>
                  </DialogDescription>
                </DialogHeader>
              </div>

              <div className="space-y-4 text-sm sm:text-[15px] leading-relaxed text-slate-700 dark:text-slate-300">
                <p className="font-semibold text-slate-900 dark:text-white">{selectedPost.excerpt}</p>
                {selectedPost.body.map((paragraph, idx) => (
                  <p key={idx}>{paragraph}</p>
                ))}
                <p className="text-xs text-slate-500 dark:text-slate-400 italic pt-2 border-t border-slate-100 dark:border-slate-800">
                  Article preview — full editorial edition coming soon.
                </p>
              </div>

              <DialogFooter className="mx-0 mb-0 px-0 pb-0 pt-2 bg-transparent border-t-0 flex sm:justify-between items-center gap-2">
                <Link href="/demo">
                  <Button variant="outline" size="sm" className="rounded-xl font-semibold">
                    Try Interactive Demo
                  </Button>
                </Link>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setSelectedPost(null)}
                  className="bg-[#16795A] hover:bg-[#115E46] text-white rounded-xl font-bold px-5"
                >
                  Close
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Footer />
    </div>
  )
}
