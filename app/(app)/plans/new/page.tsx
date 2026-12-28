"use client"

import React, { Suspense, useEffect, useMemo, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { experimental_useObject as useObject } from "@ai-sdk/react"
import { toast } from "sonner"
import { AnimatePresence } from "framer-motion"
import {
  Calendar,
  ListChecks,
  Loader2,
  MapPin,
  Sparkles,
  Users,
  Wallet,
  X,
} from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { itineraryResponseSchema } from "@/lib/ai/prompts"
import { getTemplateBySlug } from "@/lib/data/templates"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { PlanNewStepBasics } from "@/components/shared/PlanNewStepBasics"
import { PlanNewStepPreferences } from "@/components/shared/PlanNewStepPreferences"
import { PlanNewStepGeneration } from "@/components/shared/PlanNewStepGeneration"

interface GroupOption {
  id: string
  name: string
  description?: string | null
  isAdmin?: boolean
}

function getDateOffsetIso(daysFromToday: number): string {
  const date = new Date()
  date.setUTCDate(date.getUTCDate() + daysFromToday)
  return date.toISOString().split("T")[0]
}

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

function NewPlanPageContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const supabase = useMemo(() => createClient(), [])
  const [step, setStep] = useState(1)
  const [groups, setGroups] = useState<GroupOption[]>([])

  const [destinationQuery, setDestinationQuery] = useState("")
  const [destination, setDestination] = useState<any>(null)
  const [startDate, setStartDate] = useState("")
  const [endDate, setEndDate] = useState("")
  const [budget, setBudget] = useState("")
  const [currency, setCurrency] = useState("USD")
  const [groupId, setGroupId] = useState("")

  const [tripType, setTripType] = useState("leisure")
  const [pace, setPace] = useState("moderate")
  const [dietaryNotes, setDietaryNotes] = useState("")
  const [mustHaves, setMustHaves] = useState("")
  const [avoid, setAvoid] = useState("")

  const [isGenerating, setIsGenerating] = useState(false)
  const [generationStatus, setGenerationStatus] = useState<
    "idle" | "initializing" | "streaming" | "saving" | "ready"
  >("idle")
  const [generationError, setGenerationError] = useState<string | null>(null)
  const planIdRef = useRef<string | null>(null)

  const templateSlugParam = searchParams.get("template")
  const urlGroupId = searchParams.get("groupId")
  const selectedTemplate = useMemo(
    () => (templateSlugParam ? getTemplateBySlug(templateSlugParam) : undefined),
    [templateSlugParam]
  )
  const [templateDismissed, setTemplateDismissed] = useState(false)
  const [templateStartDate, setTemplateStartDate] = useState(() => getDateOffsetIso(14))
  const [templateGroupId, setTemplateGroupId] = useState("")
  const [isCloningTemplate, setIsCloningTemplate] = useState(false)

  useEffect(() => {
    setTemplateDismissed(false)
  }, [templateSlugParam])

  useEffect(() => {
    if (urlGroupId) {
      setGroupId(urlGroupId)
      setTemplateGroupId(urlGroupId)
    }
  }, [urlGroupId])

  useEffect(() => {
    let active = true
    async function fetchGroups() {
      const [{ data: groupsData }, { data: authData }] = await Promise.all([
        supabase.from("groups").select("id, name, description"),
        supabase.auth.getUser(),
      ])

      if (!active || !groupsData) return

      const adminGroupIds = new Set<string>()
      if (authData?.user) {
        const { data: memberships } = await supabase
          .from("group_members")
          .select("group_id, role")
          .eq("user_id", authData.user.id)
          .eq("role", "admin")

        memberships?.forEach((m: { group_id: string }) => adminGroupIds.add(m.group_id))
      }

      if (!active) return
      setGroups(
        groupsData.map((g: { id: string; name: string; description?: string | null }) => ({
          ...g,
          isAdmin: adminGroupIds.has(g.id),
        }))
      )
    }

    void fetchGroups()
    return () => {
      active = false
    }
  }, [supabase])

  const adminGroups = useMemo(() => groups.filter((g) => g.isAdmin), [groups])

  // Ensure a preselected non-admin groupId isn't submitted when cloning a template
  useEffect(() => {
    if (templateGroupId && adminGroups.length > 0 && !adminGroups.some((g) => g.id === templateGroupId)) {
      setTemplateGroupId("")
    }
  }, [adminGroups, templateGroupId])

  // 50-second timeout guard against stuck streams
  useEffect(() => {
    let timeout: NodeJS.Timeout
    if (isGenerating && (generationStatus === "initializing" || generationStatus === "streaming")) {
      timeout = setTimeout(() => {
        setIsGenerating(false)
        setGenerationStatus("idle")
        setGenerationError("Generation took longer than expected. Please tap Retry to generate your itinerary.")
        toast.error("Generation timed out. Please tap Retry.")
      }, 50000)
    }
    return () => clearTimeout(timeout)
  }, [isGenerating, generationStatus])

  const { submit, error } = useObject({
    api: "/api/plans/generate",
    schema: itineraryResponseSchema,
    onFinish: () => {
      setGenerationStatus("saving")
      toast.info("Saving itinerary to your workspace...")
      if (planIdRef.current) {
        const pollInterval = setInterval(async () => {
          try {
            const { data } = await supabase
              .from("itinerary_items")
              .select("id")
              .eq("plan_id", planIdRef.current)
              .limit(1)

            if (data && data.length > 0) {
              clearInterval(pollInterval)
              setGenerationStatus("ready")
              setTimeout(() => {
                router.push(`/plans/${planIdRef.current}/edit`)
              }, 1200)
            }
          } catch {
            // keep polling
          }
        }, 1500)

        setTimeout(() => {
          clearInterval(pollInterval)
          router.push(`/plans/${planIdRef.current}/edit`)
        }, 12000)
      }
    },
    onError: (err) => {
      setIsGenerating(false)
      setGenerationStatus("idle")
      setGenerationError(err.message || "We encountered a temporary connection issue while streaming your itinerary. Please tap Retry.")
      toast.error(err.message || "Failed to generate plan")
    },
  })

  const todayStr = new Date().toISOString().split("T")[0]

  const handleCloneTemplate = async () => {
    if (!selectedTemplate) return

    if (templateStartDate && templateStartDate < todayStr) {
      toast.error("Start date cannot be in the past.")
      return
    }

    setIsCloningTemplate(true)
    try {
      const payload: {
        templateSlug: string
        startDate?: string
        groupId?: string
      } = {
        templateSlug: selectedTemplate.slug,
      }

      if (templateStartDate) {
        payload.startDate = templateStartDate
      }
      if (templateGroupId && adminGroups.some((g) => g.id === templateGroupId)) {
        payload.groupId = templateGroupId
      }

      const res = await fetch("/api/plans/from-template", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })

      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.planId) {
        throw new Error(data.error || "Failed to clone template")
      }

      toast.success(`Cloned "${selectedTemplate.title}" into your workspace!`)
      router.push(`/plans/${data.planId}`)
    } catch (err: any) {
      toast.error(err?.message || "Could not clone template. Please try again.")
    } finally {
      setIsCloningTemplate(false)
    }
  }

  const handleDismissTemplate = () => {
    setTemplateDismissed(true)
    if (templateSlugParam) {
      const params = new URLSearchParams(searchParams.toString())
      params.delete("template")
      const nextUrl = params.toString() ? `/plans/new?${params.toString()}` : "/plans/new"
      router.replace(nextUrl, { scroll: false })
    }
  }

  const handleStep1Next = () => {
    if (startDate < todayStr) {
      toast.error("Start date cannot be in the past.")
      return
    }
    if (endDate < startDate) {
      toast.error("End date must be on or after the start date.")
      return
    }
    setStep(2)
  }

  const handleGenerate = async () => {
    if (!destination || !startDate || !endDate || !budget || !groupId) {
      toast.error("Please fill in all required fields")
      return
    }

    if (startDate < todayStr) {
      toast.error("Start date cannot be in the past.")
      return
    }

    if (endDate < startDate) {
      toast.error("End date must be on or after the start date.")
      return
    }

    setIsGenerating(true)
    setGenerationStatus("initializing")
    setGenerationError(null)

    try {
      let planId = planIdRef.current
      if (!planId) {
        const createRes = await fetch("/api/plans/create", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            destination,
            startDate,
            endDate,
            budget: parseFloat(budget),
            currency,
            groupId,
            preferences: { tripType, pace, dietaryNotes, mustHaves, avoid },
          }),
        })

        if (!createRes.ok) {
          const err = await createRes.json()
          throw new Error(err.error || "Failed to create plan")
        }

        const data = await createRes.json()
        planId = data.planId
        planIdRef.current = planId
      }

      setGenerationStatus("streaming")
      submit({
        planId,
        destination,
        startDate,
        endDate,
        budget: parseFloat(budget),
        currency,
        groupId,
        preferences: { tripType, pace, dietaryNotes, mustHaves, avoid },
      })
    } catch (err: any) {
      setGenerationError(err.message || "Generation failed. Please try again.")
      toast.error(err.message || "Generation failed")
      setIsGenerating(false)
      setGenerationStatus("idle")
    }
  }

  const showTemplateBanner = Boolean(selectedTemplate && !templateDismissed && !isGenerating)

  return (
    <div className="max-w-4xl mx-auto pb-20 px-4 sm:px-0 space-y-6">
      {showTemplateBanner && selectedTemplate && (
        <section
          aria-label="Clone selected trip template"
          className="bg-white dark:bg-slate-900 rounded-3xl border border-[#16795A]/25 dark:border-[#16795A]/40 shadow-sm overflow-hidden transition-colors duration-500"
        >
          <div
            className={`bg-gradient-to-tr ${selectedTemplate.gradient} px-6 sm:px-8 py-5 text-white flex items-start justify-between gap-4`}
          >
            <div className="space-y-1.5 min-w-0">
              <div className="inline-flex items-center gap-1.5 bg-white/20 backdrop-blur-sm px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider">
                <Sparkles className="w-3 h-3" aria-hidden="true" />
                Template Ready to Clone
              </div>
              <h2 className="text-2xl font-extrabold tracking-tight truncate">
                {selectedTemplate.title}
              </h2>
              <p className="text-sm text-white/90 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {selectedTemplate.destination}, {selectedTemplate.country}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={handleDismissTemplate}
              aria-label="Dismiss template preview"
              className="p-2 rounded-full bg-white/15 hover:bg-white/25 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {selectedTemplate.summary}
            </p>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 p-3.5 border border-slate-100 dark:border-slate-800">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <Calendar className="w-3 h-3" aria-hidden="true" /> Duration
                </p>
                <p className="text-sm font-bold text-slate-900 dark:text-white mt-1">
                  {selectedTemplate.days} Days
                </p>
              </div>
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 p-3.5 border border-slate-100 dark:border-slate-800">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <Wallet className="w-3 h-3" aria-hidden="true" /> Est. Budget
                </p>
                <p className="text-sm font-bold text-slate-900 dark:text-white mt-1">
                  {formatBudget(selectedTemplate.estimatedBudget, selectedTemplate.currency)}
                </p>
              </div>
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 p-3.5 border border-slate-100 dark:border-slate-800">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <ListChecks className="w-3 h-3" aria-hidden="true" /> Activities
                </p>
                <p className="text-sm font-bold text-slate-900 dark:text-white mt-1">
                  {selectedTemplate.activities.length} pre-built
                </p>
              </div>
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 p-3.5 border border-slate-100 dark:border-slate-800">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <MapPin className="w-3 h-3" aria-hidden="true" /> Destination
                </p>
                <p className="text-sm font-bold text-slate-900 dark:text-white mt-1 truncate">
                  {selectedTemplate.country}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="template-start-date"
                  className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300"
                >
                  Start Date (optional)
                </label>
                <Input
                  id="template-start-date"
                  type="date"
                  min={todayStr}
                  value={templateStartDate}
                  onChange={(e) => setTemplateStartDate(e.target.value)}
                  className="h-11 rounded-xl"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="template-group-select"
                  className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5"
                >
                  <Users className="w-3.5 h-3.5" aria-hidden="true" />
                  Plan For
                </label>
                <select
                  id="template-group-select"
                  value={templateGroupId}
                  onChange={(e) => setTemplateGroupId(e.target.value)}
                  className="w-full h-11 rounded-xl border border-input bg-transparent px-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#16795A]/40"
                >
                  <option value="" className="bg-white dark:bg-slate-900">
                    Solo Trip (just me)
                  </option>
                  {adminGroups.map((g) => (
                    <option key={g.id} value={g.id} className="bg-white dark:bg-slate-900">
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <Button
                type="button"
                variant="ghost"
                onClick={handleDismissTemplate}
                className="text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-xl cursor-pointer"
              >
                Build from scratch with AI instead
              </Button>
              <Button
                type="button"
                disabled={isCloningTemplate}
                onClick={() => void handleCloneTemplate()}
                className="bg-[#16795A] hover:bg-[#115E46] text-white font-bold rounded-xl h-11 px-6 shadow-sm shadow-[#16795A]/25 cursor-pointer flex items-center gap-2"
              >
                {isCloningTemplate ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    Cloning Template...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" aria-hidden="true" />
                    Clone Template Now
                  </>
                )}
              </Button>
            </div>
          </div>
        </section>
      )}

      {!isGenerating ? (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-100 dark:border-slate-800/80 shadow-sm p-8 transition-colors duration-500">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-8 pb-8 border-b border-slate-100 dark:border-slate-800 gap-4 transition-colors duration-500">
            <div>
              <h1 className="text-3xl font-bold text-slate-900 dark:text-white transition-colors duration-550">
                Craft your plan
              </h1>
              <p className="text-slate-500 dark:text-slate-400 mt-1 transition-colors duration-500">
                Let Planora&apos;s AI build the perfect itinerary for your group.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {[1, 2, 3, 4].map((s) => (
                <div
                  key={s}
                  className={`w-3 h-3 rounded-full transition-all duration-300 ${
                    step >= s ? "bg-[#16795A] scale-110" : "bg-slate-200 dark:bg-slate-800"
                  }`}
                />
              ))}
            </div>
          </div>

          <AnimatePresence mode="wait">
            {step === 1 && (
              <PlanNewStepBasics
                destination={destination}
                setDestination={setDestination}
                destinationQuery={destinationQuery}
                setDestinationQuery={setDestinationQuery}
                startDate={startDate}
                setStartDate={setStartDate}
                endDate={endDate}
                setEndDate={setEndDate}
                budget={budget}
                setBudget={setBudget}
                currency={currency}
                setCurrency={setCurrency}
                onNext={handleStep1Next}
              />
            )}

            {(step === 2 || step === 3) && (
              <PlanNewStepPreferences
                step={step}
                setStep={setStep}
                groupId={groupId}
                setGroupId={setGroupId}
                groups={groups}
                tripType={tripType}
                setTripType={setTripType}
                pace={pace}
                setPace={setPace}
                mustHaves={mustHaves}
                setMustHaves={setMustHaves}
                avoid={avoid}
                setAvoid={setAvoid}
                dietaryNotes={dietaryNotes}
                setDietaryNotes={setDietaryNotes}
              />
            )}

            {step === 4 && (
              <PlanNewStepGeneration
                step={step}
                setStep={setStep}
                destination={destination}
                startDate={startDate}
                endDate={endDate}
                budget={budget}
                currency={currency}
                groupId={groupId}
                groups={groups}
                tripType={tripType}
                pace={pace}
                isGenerating={false}
                generationStatus={generationStatus}
                onGenerate={handleGenerate}
                error={generationError || error}
              />
            )}
          </AnimatePresence>
        </div>
      ) : (
        <PlanNewStepGeneration
          step={step}
          setStep={setStep}
          destination={destination}
          startDate={startDate}
          endDate={endDate}
          budget={budget}
          currency={currency}
          groupId={groupId}
          groups={groups}
          tripType={tripType}
          pace={pace}
          isGenerating={true}
          generationStatus={generationStatus}
          onGenerate={handleGenerate}
          error={generationError || error}
        />
      )}
    </div>
  )
}

export default function NewPlanPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-4xl mx-auto pb-20 px-4 sm:px-0">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-100 dark:border-slate-800/80 shadow-sm p-8 h-96 animate-pulse" />
        </div>
      }
    >
      <NewPlanPageContent />
    </Suspense>
  )
}
