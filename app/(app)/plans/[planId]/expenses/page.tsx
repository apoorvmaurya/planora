"use client"

import React, { useState, useEffect, useMemo } from "react"
import { useParams } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { useUserStore } from "@/store/userStore"
import { motion } from "framer-motion"
import {
  Plus,
  Receipt,
  Download,
  FileSpreadsheet,
  ArrowRight,
  Wallet,
  TrendingUp,
  AlertCircle,
  Trash2,
  Utensils,
  Bed,
  Train,
  Ticket,
  Tag,
  Loader2,
} from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogClose,
} from "@/components/ui/alert-dialog"
import { AddExpenseModal } from "@/components/shared/AddExpenseModal"
import { ErrorState } from "@/components/shared/ErrorState"
import { ExpensesSkeleton } from "@/components/shared/PageSkeleton"
import { UserAvatar } from "@/components/shared/UserAvatar"
import { Breadcrumb } from "@/components/shared/Breadcrumb"
import {
  calculateRawSplits,
  calculateSimplifiedSplits,
  inferExpenseCategory,
  EXPENSE_CATEGORIES,
  Expense,
  ExpenseCategory,
  Settlement,
} from "@/lib/utils/splitCalculator"
import { syncOfflineOps, offlineDB } from "@/lib/supabase/offlineSync"

type CategoryFilter = "All" | ExpenseCategory

interface MemberProfile {
  id: string
  full_name?: string | null
  avatar_url?: string | null
}

interface MemberEntry {
  role?: string | null
  user: MemberProfile
}

interface ExpenseRecord extends Expense {
  created_at?: string
  notes?: string | null
  payer?: MemberProfile | null
}

interface PlanRecord {
  id: string
  title?: string | null
  currency?: string | null
  budget_total?: number | string | null
  group_id?: string | null
  created_by?: string | null
}

const FILTER_OPTIONS: CategoryFilter[] = ["All", ...EXPENSE_CATEGORIES]

const CATEGORY_STYLES: Record<ExpenseCategory, { badge: string; iconWrap: string; icon: React.ComponentType<{ className?: string }> }> = {
  Food: {
    badge: "bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/30 dark:text-orange-300 dark:border-orange-900/50",
    iconWrap: "bg-orange-50 dark:bg-orange-950/20 text-orange-600 dark:text-orange-400",
    icon: Utensils,
  },
  Stay: {
    badge: "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/30 dark:text-indigo-300 dark:border-indigo-900/50",
    iconWrap: "bg-indigo-50 dark:bg-indigo-950/20 text-indigo-600 dark:text-indigo-400",
    icon: Bed,
  },
  Transit: {
    badge: "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/30 dark:text-sky-300 dark:border-sky-900/50",
    iconWrap: "bg-sky-50 dark:bg-sky-950/20 text-sky-600 dark:text-sky-400",
    icon: Train,
  },
  Activity: {
    badge: "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/30 dark:text-purple-300 dark:border-purple-900/50",
    iconWrap: "bg-purple-50 dark:bg-purple-950/20 text-purple-600 dark:text-purple-400",
    icon: Ticket,
  },
  Other: {
    badge: "bg-teal-50 text-[#16795A] border-teal-200 dark:bg-teal-950/30 dark:text-teal-300 dark:border-teal-900/50",
    iconWrap: "bg-teal-50 dark:bg-teal-950/20 text-[#16795A] dark:text-teal-400",
    icon: Tag,
  },
}

function escapeCsvCell(raw: string | number | null | undefined): string {
  let value = raw === null || raw === undefined ? "" : String(raw)
  // Neutralize spreadsheet formula injection characters
  if (/^[\s]*[=+\-@\t\r]/.test(value)) {
    value = `'${value}`
  }
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`
  }
  return value
}

export default function ExpensesPage() {
  const params = useParams()
  const planId = params.planId as string
  const supabase = createClient()
  const { profile } = useUserStore()

  const [expenses, setExpenses] = useState<ExpenseRecord[]>([])
  const [members, setMembers] = useState<MemberEntry[]>([])
  const [plan, setPlan] = useState<PlanRecord | null>(null)
  const [currentUserId, setCurrentUserId] = useState<string | null>(profile?.id ?? null)
  const [settlements, setSettlements] = useState<Settlement[]>([])
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [simplifyDebts, setSimplifyDebts] = useState(true)
  const [selectedCategory, setSelectedCategory] = useState<CategoryFilter>("All")
  const [expenseToDelete, setExpenseToDelete] = useState<ExpenseRecord | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (profile?.id) {
      setCurrentUserId(profile.id)
    }
  }, [profile?.id])

  const fetchData = async () => {
    setIsLoading(true)
    try {
      // Parallelize plan fetch, auth user check, and expenses API call
      const [planRes, userRes, expRes] = await Promise.all([
        supabase.from("plans").select("*").eq("id", planId).single(),
        supabase.auth.getUser().catch(() => ({ data: { user: null } })),
        fetch(`/api/plans/${planId}/expenses`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ])

      const activeUserId = userRes?.data?.user?.id ?? profile?.id ?? null
      if (activeUserId) setCurrentUserId(activeUserId)

      const pData = planRes.data as PlanRecord | null
      if (planRes.error || !pData) throw planRes.error || new Error("Plan not found")
      setPlan(pData)
      await offlineDB.plans.put({ ...pData, id: planId, data: pData })

      if (Array.isArray(expRes?.expenses)) {
        setExpenses(expRes.expenses)
        await offlineDB.expenses.put({ id: planId, planId, data: expRes.expenses })
      }

      // Fetch members with roles so admins can manage expenses
      if (pData.group_id) {
        const { data: mData } = await supabase
          .from("group_members")
          .select("role, user:profiles(*)")
          .eq("group_id", pData.group_id)
        const normalizedMembers = ((mData || []) as unknown as MemberEntry[]).filter(
          (m) => Boolean(m?.user?.id)
        )
        setMembers(normalizedMembers)
      } else if (profile) {
        setMembers([{ role: "admin", user: profile }])
      }
    } catch (err) {
      console.warn("Offline or network failed in expenses page, loading from cache:", err)
      const localPlan = await offlineDB.plans.get(planId)
      if (localPlan) {
        const planObj = (localPlan.data || localPlan) as PlanRecord
        setPlan(planObj)
        if (planObj.group_id) {
          const { data: mData } = await supabase
            .from("group_members")
            .select("role, user:profiles(*)")
            .eq("group_id", planObj.group_id)
          if (mData) {
            setMembers(
              (mData as unknown as MemberEntry[]).filter((m) => Boolean(m?.user?.id))
            )
          }
        } else if (profile) {
          setMembers([{ role: "admin", user: profile }])
        }
      }

      const localExpenses = await offlineDB.expenses.get(planId)
      if (localExpenses?.data) {
        setExpenses(localExpenses.data)
      }
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    fetchData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planId])

  useEffect(() => {
    const handleOnline = () => {
      syncOfflineOps(planId, async () => {
        const res = await fetch(`/api/plans/${planId}/expenses`)
        const data = await res.json()
        if (res.ok && Array.isArray(data.expenses)) {
          setExpenses(data.expenses)
          await offlineDB.expenses.put({ id: planId, planId, data: data.expenses })
        }
      })
    }

    window.addEventListener("online", handleOnline)
    if (navigator.onLine) {
      handleOnline()
    }
    return () => {
      window.removeEventListener("online", handleOnline)
    }
  }, [planId])

  useEffect(() => {
    if (members.length > 0) {
      const formattedMembers = members.map((m) => ({
        user_id: m.user.id,
        full_name: m.user.full_name || "Unknown",
        avatar_url: m.user.avatar_url || "",
      }))
      const newSettlements = simplifyDebts
        ? calculateSimplifiedSplits(expenses, formattedMembers)
        : calculateRawSplits(expenses, formattedMembers)
      setSettlements(newSettlements)
    } else {
      setSettlements([])
    }
  }, [expenses, members, simplifyDebts])

  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryFilter, number> = {
      All: expenses.length,
      Food: 0,
      Stay: 0,
      Transit: 0,
      Activity: 0,
      Other: 0,
    }
    for (const exp of expenses) {
      const cat = inferExpenseCategory(exp.title)
      counts[cat] += 1
    }
    return counts
  }, [expenses])

  const filteredExpenses = useMemo(() => {
    if (selectedCategory === "All") return expenses
    return expenses.filter((exp) => inferExpenseCategory(exp.title) === selectedCategory)
  }, [expenses, selectedCategory])

  const isPlanAdmin = useMemo(() => {
    if (!currentUserId || !plan) return false
    if (!plan.group_id) return !plan.created_by || plan.created_by === currentUserId
    if (plan.created_by === currentUserId) return true
    return members.some((m) => m.user.id === currentUserId && m.role === "admin")
  }, [currentUserId, plan, members])

  const getMemberName = (id: string) =>
    members.find((m) => m.user.id === id)?.user.full_name || "Unknown"
  const getMemberAvatar = (id: string) =>
    members.find((m) => m.user.id === id)?.user.avatar_url || undefined

  const canDeleteExpense = (exp: ExpenseRecord) => {
    if (!currentUserId) return false
    return isPlanAdmin || exp.paid_by === currentUserId
  }

  const handlePrint = () => {
    window.print()
  }

  const handleExportCsv = () => {
    if (!plan || filteredExpenses.length === 0) return

    const headers = ["Title", "Amount", "Currency", "Paid By", "Category", "Date", "Notes"]
    const rows = filteredExpenses.map((exp) => {
      const amount = Number(exp.amount || 0).toFixed(2)
      const currency = plan.currency || "USD"
      const paidBy = exp.payer?.full_name || getMemberName(exp.paid_by)
      const category = inferExpenseCategory(exp.title)
      const dateStr = exp.created_at
        ? new Date(exp.created_at).toISOString().slice(0, 10)
        : ""
      const notes = exp.notes || `${exp.split_type || "equal"} split`

      return [
        escapeCsvCell(exp.title),
        escapeCsvCell(amount),
        escapeCsvCell(currency),
        escapeCsvCell(paidBy),
        escapeCsvCell(category),
        escapeCsvCell(dateStr),
        escapeCsvCell(notes),
      ].join(",")
    })

    const csvContent = [headers.join(","), ...rows].join("\r\n")
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    const safeSlug = (plan.title || "plan")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
    link.href = url
    link.download = `${safeSlug || "plan"}-expenses.csv`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
    toast.success(`Exported ${filteredExpenses.length} expense${filteredExpenses.length === 1 ? "" : "s"} to CSV`)
  }

  const handleConfirmDelete = async () => {
    if (!expenseToDelete) return
    const target = expenseToDelete
    const previousExpenses = expenses
    const nextExpenses = expenses.filter((e) => e.id !== target.id)

    setIsDeleting(true)
    // Optimistically update list and balances
    setExpenses(nextExpenses)
    setExpenseToDelete(null)

    try {
      if (target.id.startsWith("temp-exp-")) {
        await offlineDB.expenses.put({ id: planId, planId, data: nextExpenses })
        toast.success("Draft expense removed")
        return
      }

      const { error } = await supabase
        .from("plan_expenses")
        .delete()
        .eq("id", target.id)
        .eq("plan_id", planId)

      if (error) throw error

      await offlineDB.expenses.put({ id: planId, planId, data: nextExpenses })
      toast.success("Expense deleted")
    } catch (err) {
      console.error("Delete expense failed:", err)
      setExpenses(previousExpenses)
      toast.error("Failed to delete expense. Please try again.")
    } finally {
      setIsDeleting(false)
    }
  }

  if (isLoading) return <ExpensesSkeleton />
  if (!plan) return <ErrorState variant="not_found" title="Plan not found" backHref="/plans" backLabel="Back to plans" />

  const currency = plan.currency || ""
  const budgetTotal = Number(plan.budget_total || 0)
  const totalSpent = expenses.reduce((acc, exp) => acc + Number(exp.amount || 0), 0)
  const perPersonAvg = members.length > 0 ? totalSpent / members.length : 0

  // Calculate who paid most
  const paidTotals: Record<string, number> = {}
  expenses.forEach((e) => {
    paidTotals[e.paid_by] = (paidTotals[e.paid_by] || 0) + Number(e.amount || 0)
  })

  let topSpenderId: string | null = null
  let topSpenderAmount = 0
  Object.entries(paidTotals).forEach(([id, amount]) => {
    if (amount > topSpenderAmount) {
      topSpenderId = id
      topSpenderAmount = amount
    }
  })
  const topSpender = members.find((m) => m.user.id === topSpenderId)?.user

  return (
    <div className="max-w-5xl mx-auto pb-20 space-y-8 px-4 sm:px-0 print:bg-white print:pb-0">
      <div className="print:hidden">
        <Breadcrumb
          items={[
            { label: "Plans", href: "/plans" },
            { label: plan?.title || "Trip Itinerary", href: `/plans/${planId}` },
            { label: "Budget & Expenses" },
          ]}
        />
      </div>

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 print:hidden">
        <div>
          <h1 className="text-3xl font-bold text-slate-900 dark:text-white transition-colors duration-500">Budget & Expenses</h1>
          <p className="text-slate-500 dark:text-slate-400 transition-colors duration-500">Track spending and settle debts</p>
        </div>
        <div className="flex flex-wrap gap-2 sm:gap-3">
          <Button
            variant="outline"
            onClick={handleExportCsv}
            disabled={filteredExpenses.length === 0}
            className="rounded-xl border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-all duration-300 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 mr-2" /> Export CSV
          </Button>
          <Button
            variant="outline"
            onClick={handlePrint}
            className="rounded-xl border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-all duration-300 cursor-pointer"
          >
            <Download className="w-4 h-4 mr-2" /> Export PDF
          </Button>
          <Button
            onClick={() => setIsModalOpen(true)}
            className="rounded-xl bg-[#16795A] hover:bg-[#115E46] text-white shadow-sm shadow-teal-600/25 cursor-pointer"
          >
            <Plus className="w-4 h-4 mr-2" /> Add Expense
          </Button>
        </div>
      </div>

      <div className="hidden print:block mb-8">
        <h1 className="text-3xl font-bold text-slate-900">{plan.title} - Expense Report</h1>
        <p className="text-slate-500">
          Generated on {mounted ? new Date().toLocaleDateString() : ""}
        </p>
      </div>

      {/* Summary Cards */}
      <div className={plan.group_id ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" : "grid grid-cols-1 sm:grid-cols-2 gap-4"}>
        <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-100 dark:border-slate-800/80 shadow-sm transition-colors duration-500">
          <p className="text-slate-500 dark:text-slate-400 text-sm font-medium mb-1 flex items-center gap-2">
            <Wallet className="w-4 h-4 text-slate-400" /> Total Spent
          </p>
          <p className="text-3xl font-bold text-slate-900 dark:text-white transition-colors duration-500">
            {currency} <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }}>{totalSpent.toFixed(2)}</motion.span>
          </p>
        </div>
        {plan.group_id && (
          <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-100 dark:border-slate-800/80 shadow-sm transition-colors duration-500">
            <p className="text-slate-500 dark:text-slate-400 text-sm font-medium mb-1 flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-slate-400" /> Per Person Avg
            </p>
            <p className="text-3xl font-bold text-slate-900 dark:text-white transition-colors duration-500">
              {currency} <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }}>{perPersonAvg.toFixed(2)}</motion.span>
            </p>
          </div>
        )}
        <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-100 dark:border-slate-800/80 shadow-sm transition-colors duration-500">
          <p className="text-slate-500 dark:text-slate-400 text-sm font-medium mb-1 flex items-center gap-2">
            <Receipt className="w-4 h-4 text-slate-400" /> Remaining Budget
          </p>
          <p className={`text-3xl font-bold ${budgetTotal - totalSpent < 0 ? "text-red-500" : "text-slate-900 dark:text-white"} transition-colors duration-500`}>
            {currency} {Math.max(0, budgetTotal - totalSpent).toFixed(2)}
          </p>
          {budgetTotal - totalSpent < 0 && (
            <p className="text-xs text-red-500 mt-1 font-medium flex items-center gap-1">
              <AlertCircle className="w-3 h-3" /> Over budget by {Math.abs(budgetTotal - totalSpent).toFixed(2)}
            </p>
          )}
        </div>
        {plan.group_id && (
          <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-100 dark:border-slate-800/80 shadow-sm flex flex-col justify-center items-center text-center transition-colors duration-500">
            {topSpender ? (
              <>
                <p className="text-slate-500 dark:text-slate-400 text-xs font-medium mb-2 uppercase tracking-wider">Top Spender</p>
                <UserAvatar
                  avatarUrl={topSpender.avatar_url || undefined}
                  name={topSpender.full_name || "Unknown"}
                  userId={topSpenderId || ""}
                  size="w-10 h-10"
                  textSize="text-sm"
                  className="mb-2 border border-slate-200 dark:border-slate-700"
                />
                <p className="font-bold text-slate-900 dark:text-white text-sm transition-colors duration-500">{topSpender.full_name || "Unknown"}</p>
                <p className="text-xs text-[#16795A] dark:text-teal-400 font-semibold">Paid {currency}{topSpenderAmount.toFixed(2)}</p>
              </>
            ) : (
              <p className="text-slate-400 dark:text-slate-500 text-sm transition-colors duration-500">No expenses yet</p>
            )}
          </div>
        )}
      </div>

      <div className={plan.group_id ? "grid lg:grid-cols-3 gap-8" : "max-w-3xl mx-auto space-y-6"}>
        {/* Expense List */}
        <div className={plan.group_id ? "lg:col-span-2 space-y-4" : "space-y-4"}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h2 className="text-xl font-bold text-slate-900 dark:text-white transition-colors duration-500">
              {selectedCategory === "All" ? "All Expenses" : `${selectedCategory} Expenses`}
              <span className="ml-2 text-sm font-normal text-slate-400">({filteredExpenses.length})</span>
            </h2>
          </div>

          {/* Category Filter Pills */}
          {expenses.length > 0 && (
            <div
              className="flex flex-wrap gap-2 print:hidden"
              role="group"
              aria-label="Filter expenses by category"
            >
              {FILTER_OPTIONS.map((cat) => {
                const isActive = selectedCategory === cat
                const count = categoryCounts[cat]
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    aria-pressed={isActive}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                      isActive
                        ? "bg-[#16795A] border-[#16795A] text-white shadow-xs"
                        : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                    }`}
                  >
                    <span>{cat}</span>
                    <span className={`text-[11px] ${isActive ? "text-teal-100" : "text-slate-400 dark:text-slate-500"}`}>
                      {count}
                    </span>
                  </button>
                )
              })}
            </div>
          )}

          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl overflow-hidden shadow-sm transition-colors duration-500">
            {expenses.length === 0 ? (
              <div className="p-8 text-center text-slate-500 dark:text-slate-400 flex flex-col items-center transition-colors duration-500">
                <Receipt className="w-12 h-12 text-slate-200 dark:text-slate-700 mb-4" />
                <p>No expenses added yet.</p>
                <p className="text-sm text-slate-400">Add your first expense to see the split.</p>
              </div>
            ) : filteredExpenses.length === 0 ? (
              <div className="p-8 text-center text-slate-500 dark:text-slate-400 flex flex-col items-center gap-3">
                <p className="text-sm">No expenses match the <span className="font-semibold">{selectedCategory}</span> category.</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSelectedCategory("All")}
                  className="rounded-xl cursor-pointer"
                >
                  Show all expenses
                </Button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredExpenses.map((exp) => {
                  const category = inferExpenseCategory(exp.title)
                  const style = CATEGORY_STYLES[category]
                  const CategoryIcon = style.icon
                  const payerName = exp.payer?.full_name || getMemberName(exp.paid_by)
                  const payerAvatar = exp.payer?.avatar_url || getMemberAvatar(exp.paid_by)
                  const allowDelete = canDeleteExpense(exp)

                  return (
                    <div
                      key={exp.id}
                      className="p-4 sm:p-6 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/30 transition-colors duration-300"
                    >
                      <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                        <div className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full flex items-center justify-center shrink-0 transition-colors duration-300 ${style.iconWrap}`}>
                          <CategoryIcon className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="font-bold text-slate-900 dark:text-white transition-colors duration-500 truncate">{exp.title}</p>
                            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border shrink-0 ${style.badge}`}>
                              {category}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500 dark:text-slate-400 mt-1 transition-colors duration-500">
                            <UserAvatar
                              avatarUrl={payerAvatar}
                              name={payerName}
                              userId={exp.paid_by}
                              size="w-4 h-4"
                              textSize="text-[6px]"
                              className="border border-slate-200 dark:border-slate-700"
                            />
                            <span>Paid by {payerName}</span>
                            <span>•</span>
                            <span className="capitalize">{exp.split_type} split</span>
                            {exp.created_at && (
                              <>
                                <span className="hidden sm:inline">•</span>
                                <span className="hidden sm:inline">
                                  {mounted ? new Date(exp.created_at).toLocaleDateString() : ""}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                        <p className="font-bold text-lg text-slate-900 dark:text-white transition-colors duration-500">
                          {currency} {Number(exp.amount || 0).toFixed(2)}
                        </p>
                        {allowDelete && (
                          <button
                            type="button"
                            onClick={() => setExpenseToDelete(exp)}
                            aria-label={`Delete ${exp.title}`}
                            title="Delete expense"
                            className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer print:hidden"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        {plan.group_id && (
          /* Settlements */
          <div className="space-y-6">
            <h2 className="text-xl font-bold text-slate-900 dark:text-white transition-colors duration-500">Who Owes Who</h2>

            <div className="flex items-center justify-between bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm transition-colors duration-500">
              <div>
                <p className="font-bold text-sm text-slate-800 dark:text-slate-200">Simplify Debts</p>
                <p className="text-xs text-slate-500">Minimize transactions between members</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={simplifyDebts}
                aria-label="Simplify debts"
                onClick={() => setSimplifyDebts(!simplifyDebts)}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#16795A] focus-visible:ring-offset-2 cursor-pointer ${
                  simplifyDebts ? "bg-[#16795A]" : "bg-slate-200 dark:bg-slate-800"
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    simplifyDebts ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </button>
            </div>

            <div className="bg-slate-900 text-white p-6 rounded-3xl shadow-lg relative overflow-hidden">
              <div className="absolute top-0 right-0 w-32 h-32 bg-[#16795A]/20 rounded-bl-full pointer-events-none" />

              {settlements.length === 0 ? (
                <div className="text-center py-8">
                  <p className="text-slate-400">Everyone is settled up!</p>
                </div>
              ) : (
                <div className="space-y-4 relative z-10">
                  {settlements.map((s, idx) => (
                    <div key={`${s.from}-${s.to}-${idx}`} className="flex items-center justify-between bg-white/10 backdrop-blur rounded-2xl p-4">
                      <div className="flex items-center gap-3">
                        <UserAvatar
                          avatarUrl={getMemberAvatar(s.from)}
                          name={getMemberName(s.from)}
                          userId={s.from}
                          size="w-8 h-8"
                          textSize="text-[10px]"
                          className="border border-white/20"
                        />
                        <div className="text-sm">
                          <p className="font-bold">{getMemberName(s.from)}</p>
                          <p className="text-white/60 text-xs">owes</p>
                        </div>
                      </div>

                      <div className="px-2">
                        <ArrowRight className="w-4 h-4 text-[#16795A]" />
                      </div>

                      <div className="flex items-center gap-3 flex-row-reverse">
                        <UserAvatar
                          avatarUrl={getMemberAvatar(s.to)}
                          name={getMemberName(s.to)}
                          userId={s.to}
                          size="w-8 h-8"
                          textSize="text-[10px]"
                          className="border border-white/20"
                        />
                        <div className="text-sm text-right">
                          <p className="font-bold">{getMemberName(s.to)}</p>
                          <p className="text-[#16795A] font-bold">{currency} {s.amount.toFixed(2)}</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Settlement Template - Future Payment Integration */}
            {settlements.length > 0 && (
              <div className="bg-gradient-to-br from-slate-800 to-slate-900 text-white p-6 rounded-3xl shadow-lg relative overflow-hidden border border-slate-700 print:hidden">
                <div className="absolute top-0 right-0 w-24 h-24 bg-purple-500/10 rounded-bl-full pointer-events-none" />
                <div className="relative z-10 text-center space-y-3">
                  <div className="w-12 h-12 mx-auto bg-white/10 backdrop-blur rounded-2xl flex items-center justify-center">
                    <Wallet className="w-6 h-6 text-purple-400" />
                  </div>
                  <h3 className="font-bold text-lg">Settle Up</h3>
                  <p className="text-sm text-slate-400 max-w-xs mx-auto">
                    One-tap payment settlement via UPI, Stripe, or PayPal is coming soon.
                  </p>
                  <div className="flex justify-center gap-2 pt-2">
                    <span className="bg-white/10 backdrop-blur text-xs font-bold px-3 py-1.5 rounded-full text-slate-300">UPI</span>
                    <span className="bg-white/10 backdrop-blur text-xs font-bold px-3 py-1.5 rounded-full text-slate-300">Stripe</span>
                    <span className="bg-white/10 backdrop-blur text-xs font-bold px-3 py-1.5 rounded-full text-slate-300">PayPal</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <AddExpenseModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        planId={planId}
        members={members}
        onSuccess={fetchData}
      />

      <AlertDialog
        open={Boolean(expenseToDelete)}
        onOpenChange={(open) => {
          if (!open && !isDeleting) setExpenseToDelete(null)
        }}
      >
        <AlertDialogContent className="dark:bg-slate-900 dark:border-slate-800">
          <AlertDialogHeader>
            <AlertDialogTitle className="dark:text-white">Delete expense?</AlertDialogTitle>
            <AlertDialogDescription className="dark:text-slate-400">
              Are you sure you want to delete{" "}
              <span className="font-semibold text-slate-900 dark:text-slate-200">
                {expenseToDelete?.title}
              </span>
              {expenseToDelete
                ? ` (${currency} ${Number(expenseToDelete.amount || 0).toFixed(2)})`
                : ""}
              ? Balances and settlements will update immediately.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose
              disabled={isDeleting}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Cancel
            </AlertDialogClose>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmDelete}
              disabled={isDeleting}
              className="rounded-xl cursor-pointer"
            >
              {isDeleting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Trash2 className="w-4 h-4 mr-2" />}
              Delete
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

