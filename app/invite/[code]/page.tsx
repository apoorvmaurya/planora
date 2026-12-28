"use client"

import React, { useState, useEffect } from "react"
import { useParams, useRouter } from "next/navigation"
import { motion } from "framer-motion"
import { Users, Loader2, CheckCircle2, XCircle, ArrowRight, LogIn } from "lucide-react"
import { Button } from "@/components/ui/button"
import Link from "next/link"
import { createClient } from "@/lib/supabase/client"

export default function InvitePage() {
  const params = useParams()
  const router = useRouter()
  const code = (params.code as string) || ""

  const [status, setStatus] = useState<
    "checking" | "unauthenticated" | "ready" | "joining" | "success" | "error" | "already"
  >("checking")
  const [groupName, setGroupName] = useState("")
  const [groupId, setGroupId] = useState("")
  const [errorMsg, setErrorMsg] = useState("")

  useEffect(() => {
    let active = true
    async function checkAuth() {
      try {
        const supabase = createClient()
        const { data: { user } } = await supabase.auth.getUser()
        if (!active) return
        if (!user) {
          setStatus("unauthenticated")
        } else {
          setStatus("ready")
        }
      } catch {
        if (!active) return
        setStatus("unauthenticated")
      }
    }
    checkAuth()
    return () => {
      active = false
    }
  }, [])

  const handleJoinGroup = async () => {
    setStatus("joining")
    setErrorMsg("")
    try {
      const res = await fetch("/api/groups/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invite_code: code }),
      })

      const data = await res.json().catch(() => ({}))

      if (res.status === 409) {
        setStatus("already")
        setGroupId(data.groupId || "")
        setGroupName(data.error || "this group")
        return
      }

      if (res.status === 401) {
        setStatus("unauthenticated")
        return
      }

      if (!res.ok) {
        setStatus("error")
        setErrorMsg(data.error || "Failed to join group")
        return
      }

      setStatus("success")
      setGroupId(data.groupId)
      setGroupName(data.groupName)
    } catch {
      setStatus("error")
      setErrorMsg("Something went wrong. Please try again.")
    }
  }

  const loginHref = `/login?next=${encodeURIComponent(`/invite/${code}`)}`

  return (
    <main className="premium-page-wrapper">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="premium-card text-center"
      >
        {status === "checking" && (
          <div className="space-y-4">
            <div className="w-16 h-16 mx-auto bg-teal-50 dark:bg-teal-950/30 rounded-full flex items-center justify-center">
              <Loader2 className="w-8 h-8 text-[#16795A] animate-spin" aria-hidden="true" />
            </div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Loading invite...</h1>
            <p className="text-slate-500 dark:text-slate-400">Checking your invite link.</p>
          </div>
        )}

        {status === "unauthenticated" && (
          <div className="space-y-6">
            <div className="w-16 h-16 mx-auto bg-teal-50 dark:bg-teal-950/30 rounded-full flex items-center justify-center">
              <Users className="w-8 h-8 text-[#16795A]" aria-hidden="true" />
            </div>
            <div className="space-y-2">
              <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">You&apos;re invited to a group!</h1>
              <p className="text-slate-500 dark:text-slate-400">
                Sign in to your Planora account to accept this invitation and start planning together.
              </p>
            </div>
            <div className="space-y-3">
              <Link href={loginHref} className="block">
                <Button className="w-full btn-teal-primary">
                  <LogIn className="w-4 h-4 mr-2" aria-hidden="true" />
                  Sign In to Join
                </Button>
              </Link>
              <Link href="/" className="block">
                <Button variant="outline" className="w-full btn-slate-outline">
                  Back to Home
                </Button>
              </Link>
            </div>
          </div>
        )}

        {status === "ready" && (
          <div className="space-y-6">
            <div className="w-16 h-16 mx-auto bg-teal-50 dark:bg-teal-950/30 rounded-full flex items-center justify-center">
              <Users className="w-8 h-8 text-[#16795A]" aria-hidden="true" />
            </div>
            <div className="space-y-2">
              <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Accept Group Invite</h1>
              <p className="text-slate-500 dark:text-slate-400">
                Confirm below to join this trip group on Planora.
              </p>
            </div>
            <div className="space-y-3">
              <Button onClick={() => void handleJoinGroup()} className="w-full btn-teal-primary">
                Join Group <ArrowRight className="w-4 h-4 ml-2" aria-hidden="true" />
              </Button>
              <Link href="/dashboard" className="block">
                <Button variant="outline" className="w-full btn-slate-outline">
                  Cancel
                </Button>
              </Link>
            </div>
          </div>
        )}

        {status === "joining" && (
          <div className="space-y-4">
            <div className="w-16 h-16 mx-auto bg-teal-50 dark:bg-teal-950/30 rounded-full flex items-center justify-center">
              <Loader2 className="w-8 h-8 text-[#16795A] animate-spin" aria-hidden="true" />
            </div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Joining group...</h1>
            <p className="text-slate-500 dark:text-slate-400">Hang tight, we&apos;re adding you to the group.</p>
          </div>
        )}

        {status === "success" && (
          <div className="space-y-6">
            <div className="w-16 h-16 mx-auto bg-emerald-50 dark:bg-emerald-950/30 rounded-full flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8 text-emerald-500" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 mb-2">You&apos;re in! 🎉</h1>
              <p className="text-slate-500 dark:text-slate-400">
                You&apos;ve joined <strong className="text-slate-900 dark:text-slate-100">{groupName}</strong>. Start planning your trip together.
              </p>
            </div>
            <Button
              onClick={() => router.push(`/groups/${groupId}`)}
              className="w-full btn-teal-primary"
            >
              Go to group <ArrowRight className="w-4 h-4 ml-2" aria-hidden="true" />
            </Button>
          </div>
        )}

        {status === "already" && (
          <div className="space-y-6">
            <div className="w-16 h-16 mx-auto bg-blue-50 dark:bg-blue-950/30 rounded-full flex items-center justify-center">
              <Users className="w-8 h-8 text-blue-500" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 mb-2">Already a member</h1>
              <p className="text-slate-500 dark:text-slate-400">You&apos;re already part of this group.</p>
            </div>
            <Button
              onClick={() => router.push(groupId ? `/groups/${groupId}` : "/groups")}
              className="w-full btn-teal-primary"
            >
              Go to group <ArrowRight className="w-4 h-4 ml-2" aria-hidden="true" />
            </Button>
          </div>
        )}

        {status === "error" && (
          <div className="space-y-6">
            <div className="w-16 h-16 mx-auto bg-red-50 dark:bg-red-950/30 rounded-full flex items-center justify-center">
              <XCircle className="w-8 h-8 text-red-500" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 mb-2">Couldn&apos;t join</h1>
              <p className="text-slate-500 dark:text-slate-400">{errorMsg}</p>
            </div>
            <div className="flex gap-3">
              <Link href="/dashboard" className="flex-1">
                <Button variant="outline" className="w-full btn-slate-outline">Dashboard</Button>
              </Link>
              <Link href={loginHref} className="flex-1">
                <Button className="w-full btn-teal-primary">Login</Button>
              </Link>
            </div>
          </div>
        )}
      </motion.div>
    </main>
  )
}
