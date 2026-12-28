"use client"

import React, { useState, useEffect, useCallback } from "react"
import { useParams } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { useUserStore } from "@/store/userStore"
import { motion, AnimatePresence } from "framer-motion"
import {
  ImagePlus,
  Sparkles,
  Heart,
  Share2,
  CheckCircle2,
  RefreshCw,
  Pencil,
  Save,
  X,
  Link2,
  Link2Off,
  ExternalLink,
  Trash2,
  Loader2,
  Copy,
  ShieldCheck,
} from "lucide-react"
import confetti from "canvas-confetti"
import { AddMemoryModal } from "@/components/shared/AddMemoryModal"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
} from "@/components/ui/alert-dialog"
import { UserAvatar } from "@/components/shared/UserAvatar"
import { Breadcrumb } from "@/components/shared/Breadcrumb"
import { MemoriesSkeleton } from "@/components/shared/PageSkeleton"
import { ErrorState } from "@/components/shared/ErrorState"
import { toast } from "sonner"

interface MemoryRecord {
  id: string
  plan_id: string
  user_id: string
  photo_url: string
  caption: string | null
  created_at: string
  user?: { id?: string; full_name?: string | null; avatar_url?: string | null } | null
  memory_likes?: Array<{ user_id: string }>
}

interface PlanRecord {
  id: string
  title?: string | null
  destination_name?: string | null
  status?: string | null
  created_by?: string | null
  group_id?: string | null
  recap_text?: string | null
  share_token?: string | null
}

const MAX_RECAP_LENGTH = 2000

function extractMemoriesStoragePath(photoUrl: string): string | null {
  const marker = "/storage/v1/object/public/memories/"
  const idx = photoUrl.indexOf(marker)
  if (idx === -1) return null
  const rawPath = photoUrl.slice(idx + marker.length).split("?")[0]
  if (!rawPath) return null
  try {
    return decodeURIComponent(rawPath)
  } catch {
    return rawPath
  }
}

export default function MemoriesPage() {
  const params = useParams()
  const planId = params.planId as string
  const supabase = createClient()
  const { profile } = useUserStore()

  const [plan, setPlan] = useState<PlanRecord | null>(null)
  const [memories, setMemories] = useState<MemoryRecord[]>([])
  const [likedMemories, setLikedMemories] = useState<Set<string>>(new Set())
  const [isAdmin, setIsAdmin] = useState(false)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [copiedLink, setCopiedLink] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [hasError, setHasError] = useState(false)

  // AI Recap state
  const [isGeneratingRecap, setIsGeneratingRecap] = useState(false)
  const [isEditingRecap, setIsEditingRecap] = useState(false)
  const [draftRecap, setDraftRecap] = useState("")
  const [isSavingRecap, setIsSavingRecap] = useState(false)

  // Share Hub state
  const [isSharePanelOpen, setIsSharePanelOpen] = useState(false)
  const [isUpdatingShare, setIsUpdatingShare] = useState(false)
  const [shareConfirmAction, setShareConfirmAction] = useState<"rotate" | "revoke" | null>(null)

  // Lightbox state
  const [lightboxMemoryId, setLightboxMemoryId] = useState<string | null>(null)

  // Delete memory state
  const [memoryToDelete, setMemoryToDelete] = useState<MemoryRecord | null>(null)
  const [isDeletingMemory, setIsDeletingMemory] = useState(false)

  const fetchData = useCallback(async () => {
    setIsLoading(true)
    setHasError(false)
    try {
      const { data: pData, error: pError } = await supabase
        .from("plans")
        .select("*")
        .eq("id", planId)
        .single()

      if (pError || !pData) {
        setPlan(null)
        setIsAdmin(false)
        setHasError(true)
        return
      }
      setPlan(pData as PlanRecord)

      // Determine whether current user is a plan admin
      let admin = false
      if (profile?.id) {
        if (pData.created_by === profile.id) {
          admin = true
        } else if (pData.group_id) {
          const { data: member } = await supabase
            .from("group_members")
            .select("role")
            .eq("group_id", pData.group_id)
            .eq("user_id", profile.id)
            .maybeSingle()
          admin = member?.role === "admin"
        }
      }
      setIsAdmin(admin)

      // Trigger Confetti if completed and hasn't triggered yet
      if (pData.status === "completed" && !sessionStorage.getItem(`confetti_${planId}`)) {
        confetti({ particleCount: 150, spread: 70, origin: { y: 0.6 } })
        sessionStorage.setItem(`confetti_${planId}`, "true")
      }

      const { data: mData } = await supabase
        .from("trip_memories")
        .select(`
          *,
          user:profiles(id, full_name, avatar_url),
          memory_likes(user_id)
        `)
        .eq("plan_id", planId)
        .order("created_at", { ascending: false })

      if (mData) {
        const typedMemories = mData as unknown as MemoryRecord[]
        setMemories(typedMemories)
        if (profile?.id) {
          const liked = new Set(
            typedMemories
              .filter((m) => (m.memory_likes ?? []).some((l) => l.user_id === profile.id))
              .map((m) => m.id)
          )
          setLikedMemories(liked)
        }
      }
    } catch (err) {
      console.error("Failed to fetch memories:", err)
      setPlan(null)
      setHasError(true)
    } finally {
      setIsLoading(false)
    }
  }, [planId, profile?.id, supabase])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  // Close lightbox on Escape key
  useEffect(() => {
    if (!lightboxMemoryId) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setLightboxMemoryId(null)
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [lightboxMemoryId])

  const handleLike = async (memoryId: string) => {
    if (!profile) return
    const isLiked = likedMemories.has(memoryId)

    setLikedMemories((prev) => {
      const next = new Set(prev)
      if (isLiked) next.delete(memoryId)
      else next.add(memoryId)
      return next
    })

    setMemories((prev) =>
      prev.map((m) => {
        if (m.id === memoryId) {
          const likes = [...(m.memory_likes ?? [])]
          if (isLiked) {
            return { ...m, memory_likes: likes.filter((l) => l.user_id !== profile.id) }
          }
          return { ...m, memory_likes: [...likes, { user_id: profile.id }] }
        }
        return m
      })
    )

    if (isLiked) {
      await supabase
        .from("memory_likes")
        .delete()
        .eq("memory_id", memoryId)
        .eq("user_id", profile.id)
    } else {
      await supabase
        .from("memory_likes")
        .insert({ memory_id: memoryId, user_id: profile.id })
    }
  }

  const getShareUrl = () => {
    if (!plan?.share_token || typeof window === "undefined") return ""
    return `${window.location.origin}/share/${plan.share_token}`
  }

  const handleShare = () => {
    if (!plan?.share_token) return
    const url = `${window.location.origin}/share/${plan.share_token}`
    navigator.clipboard
      .writeText(url)
      .then(() => {
        setCopiedLink(true)
        toast.success("Share link copied to clipboard!")
        setTimeout(() => setCopiedLink(false), 2000)
      })
      .catch(() => {
        toast.error("Could not copy link. Please copy it manually.")
      })
  }

  const handleGenerateRecap = async () => {
    setIsGeneratingRecap(true)
    try {
      const res = await fetch(`/api/plans/${planId}/recap`, {
        method: "POST",
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || "Could not generate trip recap.")
        return
      }
      setPlan((prev) => (prev ? { ...prev, recap_text: data.recap_text } : prev))
      setIsEditingRecap(false)
      if (data.source === "fallback") {
        toast.success("Trip recap created from your highlights and memories.")
      } else {
        toast.success("AI trip recap generated!")
      }
    } catch {
      toast.error("Could not reach the server to generate recap.")
    } finally {
      setIsGeneratingRecap(false)
    }
  }

  const handleStartEditRecap = () => {
    setDraftRecap(plan?.recap_text || "")
    setIsEditingRecap(true)
  }

  const handleSaveRecap = async () => {
    const trimmed = draftRecap.trim()
    if (!trimmed) {
      toast.error("Recap text cannot be empty.")
      return
    }
    if (trimmed.length > MAX_RECAP_LENGTH) {
      toast.error(`Recap must be ${MAX_RECAP_LENGTH} characters or fewer.`)
      return
    }

    setIsSavingRecap(true)
    try {
      const res = await fetch(`/api/plans/${planId}/recap`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recap_text: trimmed }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || "Could not save recap changes.")
        return
      }
      setPlan((prev) => (prev ? { ...prev, recap_text: data.recap_text } : prev))
      setIsEditingRecap(false)
      toast.success("Trip recap updated!")
    } catch {
      toast.error("Could not save recap changes.")
    } finally {
      setIsSavingRecap(false)
    }
  }

  const handleShareAction = async (action: "enable" | "rotate" | "revoke") => {
    setIsUpdatingShare(true)
    try {
      const res = await fetch(`/api/plans/${planId}/share`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || "Could not update share link.")
        return
      }

      setPlan((prev) => (prev ? { ...prev, share_token: data.share_token ?? null } : prev))
      setShareConfirmAction(null)
      setCopiedLink(false)

      if (action === "enable") {
        toast.success("Public share link enabled!")
      } else if (action === "rotate") {
        toast.success("New share link generated. Previous link no longer works.")
      } else {
        toast.success("Public share link revoked.")
      }
    } catch {
      toast.error("Could not update share link.")
    } finally {
      setIsUpdatingShare(false)
    }
  }

  const handleConfirmDeleteMemory = async () => {
    if (!memoryToDelete) return
    setIsDeletingMemory(true)
    try {
      const { data: deletedRows, error } = await supabase
        .from("trip_memories")
        .delete()
        .eq("id", memoryToDelete.id)
        .select("id")

      if (error || !deletedRows || deletedRows.length === 0) {
        toast.error(
          "Could not delete this memory. You may only be allowed to delete your own photos."
        )
        return
      }

      // Best-effort cleanup of the stored image object
      const storagePath = extractMemoriesStoragePath(memoryToDelete.photo_url)
      if (storagePath) {
        await supabase.storage.from("memories").remove([storagePath]).catch(() => undefined)
      }

      setMemories((prev) => prev.filter((m) => m.id !== memoryToDelete.id))
      setLikedMemories((prev) => {
        const next = new Set(prev)
        next.delete(memoryToDelete.id)
        return next
      })
      if (lightboxMemoryId === memoryToDelete.id) {
        setLightboxMemoryId(null)
      }
      setMemoryToDelete(null)
      toast.success("Memory deleted.")
    } catch {
      toast.error("Could not delete this memory.")
    } finally {
      setIsDeletingMemory(false)
    }
  }

  const activeLightboxMemory = lightboxMemoryId
    ? memories.find((m) => m.id === lightboxMemoryId) ?? null
    : null

  const canDeleteMemory = (memory: MemoryRecord) =>
    Boolean(profile?.id && (memory.user_id === profile.id || isAdmin))

  if (isLoading) return <MemoriesSkeleton />
  if (hasError || !plan) {
    return (
      <ErrorState
        variant="not_found"
        title="Plan not found"
        description="This plan may have been deleted or you don't have access."
        backHref="/plans"
        backLabel="Back to plans"
      />
    )
  }

  return (
    <div className="max-w-6xl mx-auto pb-20 space-y-8">
      <Breadcrumb
        items={[
          { label: "Plans", href: "/plans" },
          { label: plan.title || "Trip Itinerary", href: `/plans/${planId}` },
          { label: "Memories" },
        ]}
      />

      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900 dark:text-white flex items-center gap-3 transition-colors duration-500">
            Trip Memories
            {plan.status === "completed" && (
              <span className="bg-amber-100 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 text-xs px-2 py-1 rounded-full flex items-center gap-1 transition-colors duration-500">
                <Sparkles className="w-3 h-3" /> Completed
              </span>
            )}
          </h1>
          <p className="text-slate-500 dark:text-slate-400 transition-colors duration-500">
            Relive the best moments from {plan.destination_name || "your trip"}.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          {isAdmin ? (
            <Button
              variant="outline"
              onClick={() => setIsSharePanelOpen((open) => !open)}
              className="rounded-xl flex items-center gap-2 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-all duration-300"
              aria-expanded={isSharePanelOpen}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  plan.share_token ? "bg-emerald-500" : "bg-slate-400"
                }`}
                aria-hidden="true"
              />
              <Share2 className="w-4 h-4" />
              Share Controls
            </Button>
          ) : (
            plan.share_token && (
              <Button
                variant="outline"
                onClick={handleShare}
                className="rounded-xl flex items-center gap-2 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-all duration-300"
              >
                {copiedLink ? (
                  <CheckCircle2 className="w-4 h-4 text-green-500" />
                ) : (
                  <Share2 className="w-4 h-4" />
                )}
                {copiedLink ? "Copied Link!" : "Share Publicly"}
              </Button>
            )
          )}
          <Button
            onClick={() => setIsModalOpen(true)}
            className="rounded-xl bg-[#16795A] hover:bg-[#115E46] text-white flex items-center gap-2"
          >
            <ImagePlus className="w-4 h-4" />
            Add Memory
          </Button>
        </div>
      </div>

      {/* Admin Share Hub Bar */}
      <AnimatePresence initial={false}>
        {isAdmin && isSharePanelOpen && (
          <motion.section
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            aria-label="Share hub controls"
            className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={`p-2 rounded-xl ${
                    plan.share_token
                      ? "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                  }`}
                >
                  {plan.share_token ? (
                    <Link2 className="w-4 h-4" />
                  ) : (
                    <Link2Off className="w-4 h-4" />
                  )}
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    Public Share Hub
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                        plan.share_token
                          ? "bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
                      }`}
                    >
                      {plan.share_token ? "Link Active" : "Private"}
                    </span>
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {plan.share_token
                      ? "Anyone with this link can view the recap, highlights, and shared photos."
                      : "Enable a read-only link to share this trip album outside your group."}
                  </p>
                </div>
              </div>

              {!plan.share_token && (
                <Button
                  size="sm"
                  onClick={() => handleShareAction("enable")}
                  disabled={isUpdatingShare}
                  className="rounded-xl bg-[#16795A] hover:bg-[#115E46] text-white shrink-0"
                >
                  {isUpdatingShare ? (
                    <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                  ) : (
                    <Link2 className="w-4 h-4 mr-1.5" />
                  )}
                  Enable Public Link
                </Button>
              )}
            </div>

            {plan.share_token && (
              <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
                <input
                  type="text"
                  readOnly
                  value={getShareUrl()}
                  aria-label="Public share URL"
                  className="flex-1 min-w-0 px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 font-mono truncate focus:outline-none focus:ring-2 focus:ring-[#16795A]/30"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleShare}
                    className="rounded-xl border-slate-200 dark:border-slate-700"
                  >
                    {copiedLink ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 mr-1.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 mr-1.5" />
                    )}
                    {copiedLink ? "Copied" : "Copy Link"}
                  </Button>
                  <a
                    href={`/share/${plan.share_token}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center h-8 px-3 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 mr-1.5" />
                    Preview
                  </a>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isUpdatingShare}
                    onClick={() => setShareConfirmAction("rotate")}
                    className="rounded-xl border-amber-200 dark:border-amber-900/60 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30"
                  >
                    <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                    Rotate Link
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isUpdatingShare}
                    onClick={() => setShareConfirmAction("revoke")}
                    className="rounded-xl border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                  >
                    <Link2Off className="w-3.5 h-3.5 mr-1.5" />
                    Revoke Link
                  </Button>
                </div>
              </div>
            )}

            <p className="text-[11px] text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              Personal transit bookings, budgets, and member emails are never exposed on the public page.
            </p>
          </motion.section>
        )}
      </AnimatePresence>

      {/* AI Trip Recap Card */}
      <motion.section
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-8 border border-slate-100 dark:border-slate-800/80 shadow-sm relative overflow-hidden transition-colors duration-500"
      >
        <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-[#16795A]" />
        <div className="flex flex-col sm:flex-row gap-4 items-start">
          <div className="bg-teal-50 dark:bg-teal-950/20 p-3 rounded-2xl text-[#16795A] dark:text-teal-400 shrink-0 hidden sm:block transition-colors duration-500">
            <Sparkles className="w-6 h-6" />
          </div>
          <div className="flex-1 min-w-0 w-full">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
              <h2 className="font-bold text-slate-900 dark:text-white text-lg flex items-center gap-2 transition-colors duration-500">
                <Sparkles className="w-4 h-4 text-[#16795A] sm:hidden" />
                AI Trip Recap
              </h2>

              {isAdmin && plan.recap_text && !isEditingRecap && (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleStartEditRecap}
                    disabled={isGeneratingRecap}
                    className="rounded-xl border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                  >
                    <Pencil className="w-3.5 h-3.5 mr-1.5" />
                    Edit
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleGenerateRecap}
                    disabled={isGeneratingRecap}
                    className="rounded-xl border-slate-200 dark:border-slate-700 text-[#16795A] dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/30"
                  >
                    {isGeneratingRecap ? (
                      <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                    )}
                    {isGeneratingRecap ? "Generating..." : "Regenerate"}
                  </Button>
                </div>
              )}
            </div>

            {plan.recap_text ? (
              isEditingRecap ? (
                <div className="space-y-3 mt-2">
                  <Textarea
                    value={draftRecap}
                    onChange={(e) => setDraftRecap(e.target.value)}
                    maxLength={MAX_RECAP_LENGTH}
                    rows={5}
                    aria-label="Edit trip recap"
                    placeholder="Write a memorable recap of your trip..."
                    className="rounded-xl border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 text-slate-800 dark:text-slate-100 leading-relaxed resize-y"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-slate-400 dark:text-slate-500">
                      {draftRecap.trim().length} / {MAX_RECAP_LENGTH} characters
                    </span>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setIsEditingRecap(false)}
                        disabled={isSavingRecap}
                        className="rounded-xl"
                      >
                        <X className="w-3.5 h-3.5 mr-1" />
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleSaveRecap}
                        disabled={isSavingRecap || draftRecap.trim().length === 0}
                        className="rounded-xl bg-[#16795A] hover:bg-[#115E46] text-white"
                      >
                        {isSavingRecap ? (
                          <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                        ) : (
                          <Save className="w-3.5 h-3.5 mr-1.5" />
                        )}
                        {isSavingRecap ? "Saving..." : "Save Recap"}
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap transition-colors duration-500">
                  {plan.recap_text}
                </p>
              )
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <p className="text-slate-500 dark:text-slate-400 text-sm leading-relaxed">
                  {isAdmin
                    ? "Turn your approved itinerary highlights, memories, and trip stats into a shareable story for your group album."
                    : "The trip organizer hasn't generated a recap yet. Check back soon!"}
                </p>
                {isAdmin && (
                  <Button
                    type="button"
                    onClick={handleGenerateRecap}
                    disabled={isGeneratingRecap}
                    className="rounded-xl bg-[#16795A] hover:bg-[#115E46] text-white shrink-0"
                  >
                    {isGeneratingRecap ? (
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4 mr-2" />
                    )}
                    {isGeneratingRecap ? "Generating..." : "Generate AI Recap"}
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
      </motion.section>

      {/* Memories Masonry Grid */}
      {memories.length === 0 ? (
        <div className="text-center py-20 bg-slate-50 dark:bg-slate-900/30 rounded-3xl border-2 border-dashed border-slate-200 dark:border-slate-800 transition-colors duration-500">
          <div className="w-16 h-16 mx-auto bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-500 rounded-full flex items-center justify-center mb-4 transition-colors duration-500">
            <ImagePlus className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-white transition-colors duration-500">
            No memories yet
          </h3>
          <p className="text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto transition-colors duration-500">
            Upload the first photo to start building your trip&apos;s shared album.
          </p>
        </div>
      ) : (
        <div className="columns-1 sm:columns-2 lg:columns-3 xl:columns-4 gap-6 space-y-6">
          {memories.map((memory, i) => {
            const isLiked = likedMemories.has(memory.id)
            const likeCount = memory.memory_likes?.length || 0
            const showDelete = canDeleteMemory(memory)

            return (
              <motion.div
                key={memory.id}
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: i * 0.05 }}
                className="break-inside-avoid bg-white dark:bg-slate-900 rounded-3xl shadow-sm border border-slate-100 dark:border-slate-800/80 overflow-hidden group transition-colors duration-500"
              >
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setLightboxMemoryId(memory.id)}
                    aria-label={
                      memory.caption
                        ? `Open photo: ${memory.caption}`
                        : "Open trip memory photo"
                    }
                    className="block w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#16795A] focus-visible:ring-inset cursor-zoom-in"
                  >
                    <img
                      src={memory.photo_url}
                      alt={memory.caption || "Trip memory"}
                      className="w-full object-cover"
                    />
                  </button>

                  {/* Top-right Delete control */}
                  {showDelete && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        setMemoryToDelete(memory)
                      }}
                      aria-label="Delete memory"
                      title="Delete memory"
                      className="absolute top-3 right-3 p-2 rounded-full bg-black/45 hover:bg-red-600 text-white backdrop-blur-md opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-all"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {/* Bottom Like Overlay */}
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/60 via-black/20 to-transparent opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity flex items-end justify-between p-4">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        handleLike(memory.id)
                      }}
                      className={`pointer-events-auto flex items-center gap-1.5 px-3 py-1.5 rounded-full backdrop-blur-md transition-colors ${
                        isLiked
                          ? "bg-red-500/90 text-white"
                          : "bg-white/20 text-white hover:bg-white/30"
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${isLiked ? "fill-current" : ""}`} />
                      <span className="text-sm font-semibold">
                        {likeCount > 0 ? likeCount : "Like"}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="p-4">
                  {memory.caption && (
                    <p className="text-slate-800 dark:text-slate-200 text-sm mb-3 transition-colors duration-500">
                      {memory.caption}
                    </p>
                  )}
                  <div className="flex items-center gap-2">
                    <UserAvatar
                      avatarUrl={memory.user?.avatar_url}
                      name={memory.user?.full_name || "User"}
                      userId={memory.user?.id || memory.id}
                      size="w-6 h-6"
                      textSize="text-[8px]"
                      className="border border-slate-200 dark:border-slate-700"
                    />
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400 transition-colors duration-500">
                      {memory.user?.full_name || "Traveler"}
                    </span>
                  </div>
                </div>
              </motion.div>
            )
          })}
        </div>
      )}

      {/* Photo Lightbox Modal */}
      <AnimatePresence>
        {activeLightboxMemory && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            role="dialog"
            aria-modal="true"
            aria-label={activeLightboxMemory.caption || "Trip memory photo preview"}
            onClick={() => setLightboxMemoryId(null)}
            className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.18 }}
              onClick={(e) => e.stopPropagation()}
              className="relative max-w-4xl w-full bg-slate-950 rounded-3xl overflow-hidden border border-white/10 shadow-2xl"
            >
              <button
                type="button"
                onClick={() => setLightboxMemoryId(null)}
                aria-label="Close photo preview"
                className="absolute top-3 right-3 z-10 p-2 rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/15 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="bg-black flex items-center justify-center max-h-[72vh]">
                <img
                  src={activeLightboxMemory.photo_url}
                  alt={activeLightboxMemory.caption || "Trip memory"}
                  className="max-h-[72vh] w-full object-contain"
                />
              </div>

              <div className="p-5 sm:p-6 bg-slate-950 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-2 min-w-0">
                  {activeLightboxMemory.caption && (
                    <p className="text-sm sm:text-base text-slate-100 leading-relaxed">
                      {activeLightboxMemory.caption}
                    </p>
                  )}
                  <div className="flex items-center gap-2">
                    <UserAvatar
                      avatarUrl={activeLightboxMemory.user?.avatar_url}
                      name={activeLightboxMemory.user?.full_name || "Traveler"}
                      userId={activeLightboxMemory.user?.id || activeLightboxMemory.id}
                      size="w-6 h-6"
                      textSize="text-[8px]"
                      className="border border-white/20"
                    />
                    <span className="text-xs font-medium text-slate-300">
                      {activeLightboxMemory.user?.full_name || "Traveler"}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleLike(activeLightboxMemory.id)}
                    className={`flex items-center gap-1.5 px-3.5 py-2 rounded-full text-sm font-semibold transition-colors ${
                      likedMemories.has(activeLightboxMemory.id)
                        ? "bg-red-500 text-white"
                        : "bg-white/10 text-white hover:bg-white/20"
                    }`}
                  >
                    <Heart
                      className={`w-4 h-4 ${
                        likedMemories.has(activeLightboxMemory.id) ? "fill-current" : ""
                      }`}
                    />
                    <span>
                      {(activeLightboxMemory.memory_likes?.length || 0) > 0
                        ? activeLightboxMemory.memory_likes?.length
                        : "Like"}
                    </span>
                  </button>

                  {canDeleteMemory(activeLightboxMemory) && (
                    <button
                      type="button"
                      onClick={() => setMemoryToDelete(activeLightboxMemory)}
                      aria-label="Delete memory"
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-full text-sm font-semibold bg-white/10 text-red-300 hover:bg-red-600 hover:text-white transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                      Delete
                    </button>
                  )}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Confirm Rotate / Revoke Share Link Dialog */}
      <AlertDialog
        open={shareConfirmAction !== null}
        onOpenChange={(open) => {
          if (!open && !isUpdatingShare) setShareConfirmAction(null)
        }}
      >
        <AlertDialogContent className="dark:bg-slate-900 dark:border-slate-800">
          <AlertDialogHeader>
            <AlertDialogTitle className="dark:text-white">
              {shareConfirmAction === "rotate"
                ? "Rotate public share link?"
                : "Revoke public share link?"}
            </AlertDialogTitle>
            <AlertDialogDescription className="dark:text-slate-400">
              {shareConfirmAction === "rotate"
                ? "Anyone currently using the old link will immediately lose access. A brand new shareable link will be generated."
                : "The public share page will return 404 immediately. You can re-enable sharing at any time to create a new link."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isUpdatingShare}
              onClick={() => setShareConfirmAction(null)}
              className="rounded-xl"
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={isUpdatingShare}
              onClick={() => {
                if (shareConfirmAction) handleShareAction(shareConfirmAction)
              }}
              className={
                shareConfirmAction === "revoke"
                  ? "rounded-xl bg-red-600 hover:bg-red-700 text-white"
                  : "rounded-xl bg-amber-600 hover:bg-amber-700 text-white"
              }
            >
              {isUpdatingShare && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
              {shareConfirmAction === "rotate" ? "Rotate Link" : "Revoke Link"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirm Delete Memory Dialog */}
      <AlertDialog
        open={memoryToDelete !== null}
        onOpenChange={(open) => {
          if (!open && !isDeletingMemory) setMemoryToDelete(null)
        }}
      >
        <AlertDialogContent className="dark:bg-slate-900 dark:border-slate-800">
          <AlertDialogHeader>
            <AlertDialogTitle className="dark:text-white">Delete this memory?</AlertDialogTitle>
            <AlertDialogDescription className="dark:text-slate-400">
              This will permanently remove the photo from your trip album and public share page.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isDeletingMemory}
              onClick={() => setMemoryToDelete(null)}
              className="rounded-xl"
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={isDeletingMemory}
              onClick={handleConfirmDeleteMemory}
              className="rounded-xl bg-red-600 hover:bg-red-700 text-white"
            >
              {isDeletingMemory && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
              Delete Memory
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AddMemoryModal
        planId={planId}
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSuccess={fetchData}
      />
    </div>
  )
}
