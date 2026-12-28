"use client"

import React, { useState, useEffect, useMemo, useRef } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { Button } from "@/components/ui/button"
import { Sparkles, Bot, XCircle, User, Send, Loader2, AlertCircle, RotateCcw } from "lucide-react"
import { useChat } from "@ai-sdk/react"
import { DefaultChatTransport } from "ai"
import { MarkdownText } from "@/components/shared/MarkdownText"

interface PlanChatDrawerProps {
  isOpen: boolean
  onClose: () => void
  onOpen: () => void
  planId: string
  profileName?: string
  onPlanUpdated?: () => void
}

type ToolPartLike = {
  type: string
  toolCallId?: string
  toolName?: string
  state?: string
  input?: Record<string, any>
  output?: Record<string, any>
  errorText?: string
}

const TOOL_META: Record<string, { label: string; icon: string }> = {
  add_item: { label: "Adding Activity", icon: "➕" },
  edit_item: { label: "Updating Activity", icon: "✏️" },
  delete_item: { label: "Deleting Activity", icon: "🗑️" },
  swap_items: { label: "Swapping order", icon: "🔄" },
  bulk_update_itinerary: { label: "AI Bulk Update", icon: "✨" },
}

function isToolPart(part: { type: string }): part is ToolPartLike {
  return part.type.startsWith("tool-") || part.type === "dynamic-tool"
}

function resolveToolName(part: ToolPartLike): string {
  if (part.type === "dynamic-tool" && part.toolName) return part.toolName
  return part.type.replace(/^tool-/, "")
}

export function PlanChatDrawer({
  isOpen,
  onClose,
  onOpen,
  planId,
  profileName = "Traveler",
  onPlanUpdated
}: PlanChatDrawerProps) {
  const [chatInput, setChatInput] = useState("")
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const lastPromptRef = useRef<string | null>(null)
  const refreshedToolCallIdsRef = useRef<Set<string>>(new Set())

  const transport = useMemo(
    () => new DefaultChatTransport({ api: `/api/plans/${planId}/chat` }),
    [planId]
  )

  const { messages, sendMessage, status } = useChat({
    transport,
    onFinish: () => {
      onPlanUpdated?.()
    },
    onError: (err) => {
      console.error("PlanChatDrawer error:", err)
      setErrorMsg(err.message || "Something went wrong. Please try again.")
    },
  })

  useEffect(() => {
    let shouldRefresh = false
    for (const msg of messages) {
      for (const part of msg.parts ?? []) {
        if (!isToolPart(part)) continue
        if (part.state === "output-available") {
          const id = part.toolCallId || `${msg.id}-${part.type}`
          if (!refreshedToolCallIdsRef.current.has(id)) {
            refreshedToolCallIdsRef.current.add(id)
            shouldRefresh = true
          }
        }
      }
    }
    if (shouldRefresh) {
      onPlanUpdated?.()
    }
  }, [messages, onPlanUpdated])

  const isBusy = status === "streaming" || status === "submitted"

  const submitPrompt = (text: string) => {
    const trimmed = text.trim()
    if (!trimmed || isBusy) return
    setErrorMsg(null)
    lastPromptRef.current = trimmed
    sendMessage({ text: trimmed })
  }

  const handleSend = () => {
    if (!chatInput.trim() || isBusy) return
    submitPrompt(chatInput)
    setChatInput("")
  }

  const handleRetry = () => {
    if (lastPromptRef.current && !isBusy) {
      submitPrompt(lastPromptRef.current)
    }
  }

  return (
    <>
      <AnimatePresence>
        {!isOpen && (
          <motion.button
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0 }}
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.9 }}
            onClick={onOpen}
            aria-label="Open AI Chat"
            className="fixed bottom-6 right-6 z-40 bg-linear-to-tr from-[#16795A] to-teal-500 hover:from-[#115E46] hover:to-teal-600 text-white rounded-full p-4 shadow-xl shadow-teal-500/20 flex items-center justify-center cursor-pointer border border-teal-400/20 group"
          >
            <Sparkles className="w-6 h-6 animate-pulse group-hover:scale-110 transition-transform" />
          </motion.button>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 25, stiffness: 200 }}
            className="fixed top-0 right-0 h-full w-full sm:w-115 bg-white/95 dark:bg-slate-950/95 backdrop-blur-2xl border-l border-slate-200/50 dark:border-slate-800/50 shadow-2xl z-50 flex flex-col"
          >
            {/* Drawer Header */}
            <div className="p-5 border-b border-slate-200/60 dark:border-slate-800/60 flex items-center justify-between bg-slate-50/50 dark:bg-slate-900/35">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-linear-to-br from-teal-50 to-emerald-50 dark:from-teal-950/30 dark:to-emerald-950/30 text-[#16795A] flex items-center justify-center shadow-inner">
                  <Bot className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5 text-base">
                    Planora AI <Sparkles className="w-3.5 h-3.5 text-emerald-600 animate-pulse" />
                  </h3>
                  <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">Travel Copilot</p>
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={onClose}
                aria-label="Close Chat Drawer"
                className="rounded-full w-8 h-8 p-0 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-900 cursor-pointer"
              >
                <XCircle className="w-5 h-5" />
              </Button>
            </div>

            {/* Error Banner */}
            {errorMsg && (
              <div
                role="alert"
                className="mx-4 mt-3 p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 flex items-start gap-2.5 text-xs text-red-700 dark:text-red-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <p className="font-semibold">Unable to complete request</p>
                  <p className="opacity-90 mt-0.5 break-words">{errorMsg}</p>
                </div>
                {lastPromptRef.current && (
                  <button
                    type="button"
                    onClick={handleRetry}
                    disabled={isBusy}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-100 hover:bg-red-200 dark:bg-red-900/50 dark:hover:bg-red-900/70 font-semibold shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Retry
                  </button>
                )}
              </div>
            )}

            {/* Drawer Chat Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-linear-to-b from-slate-50/30 to-white dark:from-slate-900/10 dark:to-slate-950">
              {messages.length === 0 && (
                <div className="h-full flex flex-col items-center justify-center text-slate-400 space-y-5 py-8 text-center px-4">
                  <div className="w-14 h-14 rounded-full bg-teal-50/60 dark:bg-teal-950/20 text-[#16795A] flex items-center justify-center shadow-sm">
                    <Bot className="w-7 h-7 animate-pulse" />
                  </div>
                  <div className="space-y-1">
                    <h4 className="font-extrabold text-slate-700 dark:text-slate-200 text-sm">How can I help you, {profileName}?</h4>
                    <p className="text-xs text-slate-400 dark:text-slate-500 max-w-70">
                      Ask me to customize your activities, replan days, suggest restaurants, or check travel details.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 gap-2 w-full max-w-[320px]">
                    {["Add a coffee stop on Day 1", "Make Day 2 more relaxed", "Suggest local food options", "What should I pack for this trip?"].map((s, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => submitPrompt(s)}
                        className="text-left text-xs p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-[#16795A]/45 hover:bg-teal-50/50 dark:hover:bg-teal-950/10 transition-all text-slate-600 dark:text-slate-300 shadow-sm cursor-pointer"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((m) => (
                <div key={m.id} className={`flex gap-3 ${m.role === "user" ? "flex-row-reverse" : ""}`}>
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 shadow-sm text-xs ${
                    m.role === "user"
                      ? "bg-slate-900 dark:bg-slate-800 text-white"
                      : "bg-linear-to-br from-teal-50 to-emerald-50 dark:from-teal-950/20 dark:to-emerald-950/20 text-[#16795A]"
                  }`}>
                    {m.role === "user" ? <User className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
                  </div>
                  <div className={`rounded-2xl max-w-[85%] text-sm overflow-hidden ${
                    m.role === "user"
                      ? "bg-slate-900 dark:bg-slate-800 text-white rounded-tr-sm px-4 py-2.5"
                      : "bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 shadow-sm text-slate-800 dark:text-slate-100 rounded-tl-sm"
                  }`}>
                    {m.parts.map((part, pi) => {
                      if (part.type === "text") {
                        if (!part.text) return null
                        return (
                          <div key={pi} className={m.role === "assistant" ? "px-4 py-2.5" : "whitespace-pre-wrap leading-relaxed"}>
                            {m.role === "assistant" ? (
                              <MarkdownText content={part.text} />
                            ) : (
                              part.text
                            )}
                          </div>
                        )
                      }

                      if (isToolPart(part)) {
                        const toolName = resolveToolName(part)
                        const state = part.state
                        const output = part.output
                        const input = part.input
                        const isRunning = state === "input-streaming" || state === "input-available"
                        const isDone = state === "output-available"
                        const isOutputError = state === "output-error"
                        const isError = isOutputError || (isDone && output && (output.error || output.success === false))

                        const meta = TOOL_META[toolName] || { label: toolName.replace(/_/g, " "), icon: "⚙️" }

                        let detailsText = ""
                        if (isRunning) {
                          detailsText = toolName === "add_item" && input?.title
                            ? `Creating "${input.title}"...`
                            : "Updating workspace..."
                        } else if (isOutputError) {
                          detailsText = part.errorText || "Could not apply edits."
                        } else if (isDone) {
                          if (isError) {
                            detailsText = output?.error || "Could not apply edits."
                          } else if (toolName === "bulk_update_itinerary") {
                            detailsText = `Itinerary synced: modified ${output?.upserted_count || 0} and removed ${output?.deleted_count || 0} items.`
                          } else {
                            detailsText = "Itinerary synchronized successfully!"
                          }
                        }

                        return (
                          <div key={part.toolCallId || pi} className="mx-2 my-1.5">
                            <div className={`rounded-xl border p-2.5 flex items-center gap-3 text-xs transition-colors ${
                              isDone && !isError
                                ? "bg-emerald-50/50 dark:bg-emerald-950/15 border-emerald-200/50 dark:border-emerald-900/30 text-emerald-800 dark:text-emerald-300"
                                : isError
                                ? "bg-red-50/50 dark:bg-red-950/15 border-red-200/50 dark:border-red-900/30 text-red-700 dark:text-red-300"
                                : "bg-slate-50 dark:bg-slate-900/60 border-slate-200/60 dark:border-slate-800/60 text-slate-600 dark:text-slate-300"
                            }`}>
                              <span className="text-base shrink-0">{meta.icon}</span>
                              <div className="min-w-0 flex-1">
                                <p className="font-bold">{meta.label}</p>
                                <p className="text-[10px] opacity-80 mt-0.5 truncate">{detailsText}</p>
                              </div>
                              {isRunning && <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400 shrink-0" />}
                            </div>
                          </div>
                        )
                      }
                      return null
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Input Bar */}
            <div className="p-4 border-t border-slate-200/60 dark:border-slate-800/60 bg-white dark:bg-slate-900">
              <form onSubmit={e => { e.preventDefault(); handleSend() }} className="flex gap-2">
                <input
                  type="text"
                  value={chatInput}
                  onChange={e => setChatInput(e.target.value)}
                  placeholder="Ask Planora AI..."
                  disabled={isBusy}
                  className="flex-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#16795A]/30"
                />
                <Button
                  type="submit"
                  disabled={!chatInput.trim() || isBusy}
                  className="bg-[#16795A] hover:bg-[#115E46] text-white rounded-xl px-4 shrink-0"
                >
                  <Send className="w-4 h-4" />
                </Button>
              </form>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}
