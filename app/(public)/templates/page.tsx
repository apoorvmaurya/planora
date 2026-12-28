"use client"

import React, { useState, useEffect, useCallback } from "react"
import { motion } from "framer-motion"
import {
  ArrowLeft,
  Clock,
  MapPin,
  Sparkles,
  Filter,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  ArrowRight,
  Loader2,
  ListChecks,
} from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Footer } from "@/components/layout/Footer"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { createClient } from "@/lib/supabase/client"
import {
  TRIP_TEMPLATES,
  TEMPLATE_CATEGORIES,
  type TemplateCategory,
  type TripTemplate,
} from "@/lib/data/templates"

function formatBudget(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(amount)
  } catch {
    return `${currency} ${amount.toLocaleString()}`
  }
}

export default function TemplatesPage() {
  const router = useRouter()
  const [scrolled, setScrolled] = useState(false)
  const [selectedCategory, setSelectedCategory] = useState<"All" | TemplateCategory>("All")
  const [expandedSlug, setExpandedSlug] = useState<string | null>(null)
  const [openingSlug, setOpeningSlug] = useState<string | null>(null)

  const handleScroll = useCallback(() => {
    setScrolled(window.scrollY > 20)
  }, [])

  useEffect(() => {
    window.addEventListener("scroll", handleScroll, { passive: true })
    return () => window.removeEventListener("scroll", handleScroll)
  }, [handleScroll])

  const handleUseTemplate = async (template: TripTemplate) => {
    setOpeningSlug(template.slug)
    const targetPath = `/plans/new?template=${encodeURIComponent(template.slug)}`

    try {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()

      if (user) {
        router.push(targetPath)
      } else {
        router.push(`/login?next=${encodeURIComponent(targetPath)}`)
      }
    } catch {
      toast.error("Unable to check sign-in status. Redirecting to login...")
      router.push(`/login?next=${encodeURIComponent(targetPath)}`)
    } finally {
      setOpeningSlug(null)
    }
  }

  const togglePreview = (slug: string) => {
    setExpandedSlug((prev) => (prev === slug ? null : slug))
  }

  const filteredTemplates = TRIP_TEMPLATES.filter(
    (t) => selectedCategory === "All" || t.category === selectedCategory
  )

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors duration-500 overflow-x-hidden flex flex-col justify-between">
      {/* Background Fluid Bubbles */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden opacity-20 dark:opacity-30">
        <div className="glass-bubble bubble-anim-1 w-32 h-32 top-10 left-[10%]" />
        <div
          className="glass-bubble bubble-anim-2 w-24 h-24 bottom-20 right-[15%]"
          style={{ animationDelay: "-6s" }}
        />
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
          <Link
            href="/"
            className="flex items-center gap-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors duration-200 group text-sm font-semibold"
          >
            <ArrowLeft className="w-4 h-4 group-hover:-translate-x-1 transition-transform" />
            Back to Home
          </Link>
          <Link
            href="/"
            className="text-xl font-bold tracking-tight text-slate-900 dark:text-white"
          >
            Plan<span className="text-[#16795A]">ora</span>
          </Link>
        </motion.div>
      </motion.nav>

      {/* Main Templates Hub */}
      <main className="z-10 flex-1 max-w-6xl mx-auto w-full px-6 pt-32 pb-24">
        {/* Header */}
        <section className="text-center max-w-2xl mx-auto mb-16 space-y-6">
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            className="inline-flex items-center gap-2 bg-[#16795A]/10 border border-[#16795A]/30 px-3 py-1 rounded-full text-xs font-bold tracking-wider text-[#16795A] uppercase"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Launchpad Templates
          </motion.div>
          <motion.h1
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="text-4xl sm:text-5xl font-extrabold tracking-tight text-slate-900 dark:text-white"
          >
            Trip Templates
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="text-slate-500 dark:text-slate-400 text-lg leading-relaxed"
          >
            Don&apos;t build your trip from scratch. Start with beautiful, group-tested
            itineraries and clone them into your workspace in one click.
          </motion.p>
        </section>

        {/* Filters */}
        <section
          aria-label="Filter templates by category"
          className="flex flex-wrap gap-2 items-center justify-center mb-12"
        >
          <div className="flex items-center gap-2 text-slate-400 font-bold text-xs uppercase tracking-wider mr-2">
            <Filter className="w-3.5 h-3.5" aria-hidden="true" />
            Filters:
          </div>
          {TEMPLATE_CATEGORIES.map((category) => {
            const isSelected = selectedCategory === category
            return (
              <button
                key={category}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setSelectedCategory(category)}
                className={`px-4 py-2 rounded-full text-xs sm:text-sm font-bold transition-all border cursor-pointer ${
                  isSelected
                    ? "bg-[#16795A] border-[#16795A] text-white shadow shadow-[#16795A]/25"
                    : "bg-white/40 dark:bg-slate-900/30 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                }`}
              >
                {category}
              </button>
            )
          })}
        </section>

        {/* Templates Grid */}
        <section
          aria-live="polite"
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8"
        >
          {filteredTemplates.map((template) => {
            const isExpanded = expandedSlug === template.slug
            const isOpening = openingSlug === template.slug
            const previewActivities = template.activities.slice(0, 6)

            return (
              <article
                key={template.slug}
                data-template-tag={template.category}
                className="bg-white/70 dark:bg-slate-900/60 backdrop-blur-xl border border-slate-200/50 dark:border-slate-800/80 rounded-3xl overflow-hidden shadow-sm hover:shadow-xl transition-all duration-300 flex flex-col justify-between min-h-[26rem] relative"
              >
                {/* Header Background */}
                <div
                  className={`h-36 bg-gradient-to-tr ${template.gradient} p-6 flex flex-col justify-between text-white relative`}
                >
                  <div className="flex justify-between items-start">
                    <span className="bg-white/20 backdrop-blur-md text-[10px] font-bold tracking-widest uppercase px-2.5 py-1 rounded-md border border-white/10">
                      {template.category}
                    </span>
                    <span
                      className="text-sm font-extrabold tracking-wide"
                      aria-label={`Budget tier ${template.budgetLevel}`}
                    >
                      {template.budgetLevel}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <span className="text-xs text-white/90 font-semibold flex items-center gap-1">
                      <MapPin className="w-3 h-3" aria-hidden="true" /> {template.country}
                    </span>
                    <h2 className="font-extrabold text-xl leading-tight truncate">
                      {template.title}
                    </h2>
                  </div>
                </div>

                {/* Body Content */}
                <div className="p-6 flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-4">
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {template.summary}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5" aria-hidden="true" /> {template.days} Days
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <ListChecks className="w-3.5 h-3.5" aria-hidden="true" />{" "}
                        {template.activities.length} activities
                      </span>
                      <span className="text-slate-700 dark:text-slate-200 font-bold">
                        ~{formatBudget(template.estimatedBudget, template.currency)}
                      </span>
                    </div>

                    {isExpanded && (
                      <div
                        id={`template-preview-${template.slug}`}
                        className="space-y-2 text-xs text-slate-600 dark:text-slate-300 pt-3 border-t border-slate-100 dark:border-slate-800"
                      >
                        <span className="font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest block">
                          Sample Itinerary Highlights
                        </span>
                        {previewActivities.map((activity, idx) => (
                          <div
                            key={`${activity.day_number}-${activity.time_of_day}-${idx}`}
                            className="flex items-start gap-1.5 font-medium leading-relaxed"
                          >
                            <ChevronRight
                              className="w-3.5 h-3.5 text-[#16795A] shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                            <span>
                              <strong className="text-slate-800 dark:text-slate-200">
                                Day {activity.day_number}:
                              </strong>{" "}
                              {activity.title}
                            </span>
                          </div>
                        ))}
                        {template.activities.length > previewActivities.length && (
                          <p className="text-[11px] text-slate-400 pt-1">
                            + {template.activities.length - previewActivities.length} more
                            planned activities included when you clone.
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Preview Toggle & Launch Action */}
                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      aria-controls={`template-preview-${template.slug}`}
                      onClick={() => togglePreview(template.slug)}
                      className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-[#16795A] dark:hover:text-teal-400 transition-colors cursor-pointer py-2"
                    >
                      {isExpanded ? (
                        <>
                          <ChevronUp className="w-4 h-4" aria-hidden="true" />
                          Hide Preview
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-4 h-4" aria-hidden="true" />
                          Preview Itinerary
                        </>
                      )}
                    </button>

                    <Button
                      type="button"
                      disabled={isOpening}
                      onClick={() => void handleUseTemplate(template)}
                      className="bg-[#16795A]/10 text-[#16795A] hover:bg-[#16795A] hover:text-white rounded-xl h-10 px-4 border-0 font-bold flex items-center gap-2 cursor-pointer transition-all duration-300 text-xs sm:text-sm"
                    >
                      {isOpening ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                          Opening...
                        </>
                      ) : (
                        <>
                          Use Template
                          <ArrowRight className="w-4 h-4" aria-hidden="true" />
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </article>
            )
          })}
        </section>
      </main>

      <Footer />
    </div>
  )
}
