"use client"

import React, { useState, useEffect } from "react"
import { useParams } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { useUserStore } from "@/store/userStore"
import { motion } from "framer-motion"
import {
  Sparkles,
  Loader2,
  CalendarClock,
  Briefcase,
  CloudSun,
  MapPin,
  Thermometer,
  Droplets,
} from "lucide-react"
import { Switch } from "@/components/ui/switch"
import { ErrorState } from "@/components/shared/ErrorState"
import { Breadcrumb } from "@/components/shared/Breadcrumb"

type Preferences = {
  opt_out_t30: boolean
  opt_out_t7: boolean
  opt_out_t24: boolean
  opt_out_t0: boolean
}

type WeatherDay = {
  date: string
  weatherCode: number
  condition: string
  tempMin: number
  tempMax: number
  precipitationProbability: number | null
}

type WeatherResponse = {
  status: "ok" | "out_of_range" | "unavailable"
  destination: string
  resolvedLocation?: string
  message?: string
  days: WeatherDay[]
}

function formatShortDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number)
  if (!year || !month || !day) return isoDate
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  })
}

export default function NotificationsPage() {
  const params = useParams()
  const planId = params.planId as string
  const supabase = createClient()
  const { profile } = useUserStore()

  const [plan, setPlan] = useState<any>(null)
  const [preferences, setPreferences] = useState<Preferences>({
    opt_out_t30: false,
    opt_out_t7: false,
    opt_out_t24: false,
    opt_out_t0: false,
  })
  const [weather, setWeather] = useState<WeatherResponse | null>(null)
  const [isWeatherLoading, setIsWeatherLoading] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [hasError, setHasError] = useState(false)

  useEffect(() => {
    let isCancelled = false

    async function fetchData() {
      setIsLoading(true)
      setHasError(false)
      try {
        const { data: pData, error: pError } = await supabase
          .from("plans")
          .select("*")
          .eq("id", planId)
          .single()

        if (isCancelled) return
        if (pError || !pData) {
          setPlan(null)
          setHasError(true)
          return
        }
        setPlan(pData)

        if (profile?.id) {
          const { data: prefData } = await supabase
            .from("plan_notification_preferences")
            .select("*")
            .eq("plan_id", planId)
            .eq("user_id", profile.id)
            .maybeSingle()

          if (!isCancelled && prefData) {
            setPreferences({
              opt_out_t30: prefData.opt_out_t30,
              opt_out_t7: prefData.opt_out_t7,
              opt_out_t24: prefData.opt_out_t24,
              opt_out_t0: prefData.opt_out_t0,
            })
          }
        }
      } catch (err) {
        console.error("Failed to load notification settings:", err)
        if (!isCancelled) {
          setPlan(null)
          setHasError(true)
        }
      } finally {
        if (!isCancelled) setIsLoading(false)
      }
    }

    if (planId) {
      fetchData()
    } else {
      setIsLoading(false)
      setHasError(true)
    }

    return () => {
      isCancelled = true
    }
  }, [planId, profile?.id, supabase])

  useEffect(() => {
    if (!plan || !planId) return
    const controller = new AbortController()

    async function fetchWeather() {
      setIsWeatherLoading(true)
      try {
        const res = await fetch(`/api/plans/${planId}/weather`, {
          signal: controller.signal,
        })
        if (!res.ok) {
          setWeather({
            status: "unavailable",
            destination: plan.destination_name || "",
            days: [],
            message: "Live weather is temporarily unavailable.",
          })
          return
        }
        const data = (await res.json()) as WeatherResponse
        setWeather(data)
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return
        setWeather({
          status: "unavailable",
          destination: plan.destination_name || "",
          days: [],
          message: "Live weather is temporarily unavailable.",
        })
      } finally {
        if (!controller.signal.aborted) {
          setIsWeatherLoading(false)
        }
      }
    }

    fetchWeather()

    return () => {
      controller.abort()
    }
  }, [plan, planId])

  const handleToggle = async (key: keyof Preferences, checked: boolean) => {
    if (!profile) return

    setPreferences((prev) => ({ ...prev, [key]: checked }))
    setIsSaving(true)

    try {
      const { error } = await supabase
        .from("plan_notification_preferences")
        .upsert(
          {
            plan_id: planId,
            user_id: profile.id,
            [key]: checked,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "plan_id,user_id" }
        )

      if (error) throw error
    } catch (err) {
      console.error("Failed to update preferences", err)
      // Revert on fail
      setPreferences((prev) => ({ ...prev, [key]: !checked }))
    } finally {
      setIsSaving(false)
    }
  }

  if (isLoading)
    return (
      <div className="text-center py-20 text-slate-500 dark:text-slate-400 transition-colors duration-300">
        Loading settings...
      </div>
    )
  if (hasError || !plan)
    return (
      <ErrorState
        variant="not_found"
        title="Plan not found"
        backHref="/plans"
        backLabel="Back to plans"
      />
    )

  const renderT24Preview = () => {
    if (isWeatherLoading) {
      return (
        <div className="space-y-2">
          <p className="text-sm leading-tight text-white/90">
            Tomorrow is the day! Checking live forecast for {plan.destination_name}...
          </p>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white/75">
            <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
            Fetching forecast
          </span>
        </div>
      )
    }

    if (weather?.status === "ok" && weather.days.length > 0) {
      const firstDay = weather.days[0]
      const extraDays = weather.days.slice(1, 4)

      return (
        <div className="space-y-2.5">
          <p className="text-sm leading-tight text-white/90">
            Tomorrow is the day! {plan.destination_name} looks{" "}
            <span className="font-semibold text-white">
              {firstDay.condition.toLowerCase()}
            </span>{" "}
            ({formatShortDate(firstDay.date)}).
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white">
              <Thermometer className="w-3 h-3 text-amber-300" aria-hidden="true" />
              {firstDay.tempMin}° / {firstDay.tempMax}°C
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white">
              <Droplets className="w-3 h-3 text-sky-300" aria-hidden="true" />
              {firstDay.precipitationProbability ?? 0}% rain
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-teal-500/25 border border-teal-400/30 px-2.5 py-1 text-[11px] font-semibold text-teal-200">
              {firstDay.condition}
            </span>
          </div>
          {extraDays.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1 border-t border-white/10">
              {extraDays.map((day) => (
                <span
                  key={day.date}
                  className="inline-flex items-center gap-1 rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-medium text-white/75"
                >
                  <span className="text-white/90">{formatShortDate(day.date)}:</span>
                  {day.tempMin}°/{day.tempMax}° · {day.precipitationProbability ?? 0}%
                </span>
              ))}
            </div>
          )}
        </div>
      )
    }

    if (weather?.status === "out_of_range") {
      return (
        <div className="space-y-2">
          <p className="text-sm leading-tight text-white/90">
            Tomorrow is the day! Live weather for {plan.destination_name} will unlock closer to departure.
          </p>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white/75">
            <CloudSun className="w-3 h-3 text-amber-300" aria-hidden="true" />
            {weather.message || "Forecast available within 16 days of departure."}
          </span>
        </div>
      )
    }

    return (
      <div className="space-y-2">
        <p className="text-sm leading-tight text-white/90">
          Tomorrow is the day! Check the latest weather for {plan.destination_name} before you head out.
        </p>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white/70">
          <CloudSun className="w-3 h-3 text-slate-300" aria-hidden="true" />
          {weather?.message || "Live forecast currently unavailable"}
        </span>
      </div>
    )
  }

  const triggers = [
    {
      key: "opt_out_t30" as keyof Preferences,
      title: "T-30 Excitement Spark",
      description: "A hype-building reminder 30 days before the trip starts.",
      icon: <CalendarClock className="w-5 h-5" />,
      preview: (
        <p className="text-sm leading-tight text-white/90">
          Only 30 days until {plan.destination_name}! Get ready! 🎉
        </p>
      ),
    },
    {
      key: "opt_out_t7" as keyof Preferences,
      title: "T-7 Packing Nudge",
      description: "A reminder to start packing 7 days out.",
      icon: <Briefcase className="w-5 h-5" />,
      preview: (
        <p className="text-sm leading-tight text-white/90">
          1 Week Left! Time to start packing for {plan.destination_name}! 🧳
        </p>
      ),
    },
    {
      key: "opt_out_t24" as keyof Preferences,
      title: "T-24 Hype Drop",
      description: "The final 24-hour live weather and hype check.",
      icon: <CloudSun className="w-5 h-5" />,
      preview: renderT24Preview(),
    },
    {
      key: "opt_out_t0" as keyof Preferences,
      title: "Day-of Morning Brief",
      description: "An energetic morning push on the day the trip starts.",
      icon: <MapPin className="w-5 h-5" />,
      preview: (
        <p className="text-sm leading-tight text-white/90">
          Trip Day! It&apos;s finally here. Let&apos;s conquer {plan.destination_name}! 🗺️
        </p>
      ),
    },
  ]

  return (
    <div className="max-w-3xl mx-auto pb-20 space-y-8 px-4 sm:px-0">
      <Breadcrumb
        items={[
          { label: "Plans", href: "/plans" },
          { label: plan?.title || "Trip Itinerary", href: `/plans/${planId}` },
          { label: "Momentum Engine" },
        ]}
      />
      <div>
        <h1 className="text-3xl font-bold text-slate-900 dark:text-white transition-colors duration-500">
          Momentum Engine
        </h1>
        <p className="text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-2 transition-colors duration-500">
          Manage AI-powered push notifications for this trip.
          <span className="inline-flex items-center gap-1 text-[#16795A] dark:text-teal-400 bg-teal-50 dark:bg-teal-950/20 px-2 py-0.5 rounded-full text-xs font-semibold transition-colors duration-500">
            <Sparkles className="w-3 h-3" /> Powered by AI
          </span>
        </p>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl overflow-hidden shadow-sm divide-y divide-slate-100 dark:divide-slate-800 transition-colors duration-500">
        {triggers.map((trigger, i) => (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.1 }}
            key={trigger.key}
            className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-6 hover:bg-slate-50 dark:hover:bg-slate-800/35 transition-colors duration-500"
          >
            <div className="flex gap-4 items-start flex-1">
              <div className="bg-slate-100 dark:bg-slate-800 p-3 rounded-2xl text-slate-600 dark:text-slate-300 shrink-0 transition-colors duration-500">
                {trigger.icon}
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="font-bold text-slate-900 dark:text-white transition-colors duration-500">
                  {trigger.title}
                </h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 transition-colors duration-500">
                  {trigger.description}
                </p>

                <div className="mt-4 bg-slate-900 dark:bg-slate-950 text-white p-4 rounded-2xl shadow-lg inline-block relative max-w-sm border border-slate-800">
                  <div className="absolute -top-2 left-4 w-4 h-4 bg-slate-900 dark:bg-slate-950 border-t border-l border-slate-800 dark:border-slate-800 rotate-45" />
                  <div className="flex items-center gap-2 mb-1.5">
                    <img
                      src="/icon-192x192.png"
                      className="w-4 h-4 rounded-sm bg-white"
                      alt=""
                    />
                    <span className="text-[10px] font-bold text-white/60 uppercase tracking-wider">
                      Planora
                    </span>
                  </div>
                  {trigger.preview}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between sm:flex-col sm:items-end gap-3 shrink-0 pt-4 sm:pt-0 border-t sm:border-0 border-slate-100 dark:border-slate-800">
              <span className="text-sm font-medium text-slate-500 dark:text-slate-400 transition-colors duration-500">
                {preferences[trigger.key] ? "Opted out" : "Enabled"}
              </span>
              <Switch
                checked={!preferences[trigger.key]}
                onCheckedChange={(checked: boolean) => handleToggle(trigger.key, !checked)}
                disabled={isSaving}
                className="data-[state=checked]:bg-[#16795A]"
              />
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  )
}
