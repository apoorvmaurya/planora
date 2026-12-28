import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { getPlanAccess } from "@/lib/security/access"

export interface WeatherDay {
  date: string
  weatherCode: number
  condition: string
  tempMin: number
  tempMax: number
  precipitationProbability: number | null
}

const CACHE_HEADERS = {
  "Cache-Control": "private, max-age=1800",
}

const WMO_CONDITIONS: Record<number, string> = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Foggy",
  48: "Rime fog",
  51: "Light drizzle",
  53: "Drizzle",
  55: "Heavy drizzle",
  56: "Freezing drizzle",
  57: "Heavy freezing drizzle",
  61: "Light rain",
  63: "Rain",
  65: "Heavy rain",
  66: "Freezing rain",
  67: "Heavy freezing rain",
  71: "Light snow",
  73: "Snow",
  75: "Heavy snow",
  77: "Snow grains",
  80: "Light showers",
  81: "Rain showers",
  82: "Heavy showers",
  85: "Snow showers",
  86: "Heavy snow showers",
  95: "Thunderstorm",
  96: "Thunderstorm w/ hail",
  99: "Severe thunderstorm",
}

function getWmoCondition(code: number): string {
  return WMO_CONDITIONS[code] ?? "Variable conditions"
}

function normalizeIsoDate(value: unknown): string | null {
  if (typeof value !== "string" || value.trim().length === 0) return null
  const match = value.trim().match(/^(\d{4}-\d{2}-\d{2})/)
  return match ? match[1] : null
}

async function geocodeDestination(destination: string): Promise<{
  latitude: number
  longitude: number
  resolvedLocation: string
} | null> {
  const candidates = [destination.trim()]
  const primaryCity = destination.split(",")[0]?.trim()
  if (primaryCity && primaryCity.toLowerCase() !== destination.trim().toLowerCase()) {
    candidates.push(primaryCity)
  }

  for (const query of candidates) {
    if (!query) continue
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=1&format=json`
    const res = await fetch(url, {
      signal: AbortSignal.timeout(6000),
      next: { revalidate: 1800 },
    })
    if (!res.ok) continue

    const data = await res.json()
    const first = Array.isArray(data?.results) ? data.results[0] : null
    if (
      first &&
      typeof first.latitude === "number" &&
      Number.isFinite(first.latitude) &&
      typeof first.longitude === "number" &&
      Number.isFinite(first.longitude)
    ) {
      const parts = [first.name, first.admin1, first.country].filter(
        (part): part is string => typeof part === "string" && part.trim().length > 0
      )
      return {
        latitude: first.latitude,
        longitude: first.longitude,
        resolvedLocation: parts.length > 0 ? Array.from(new Set(parts)).join(", ") : destination,
      }
    }
  }

  return null
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ planId: string }> }
) {
  const { planId } = await params
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { isAuthorized, plan } = await getPlanAccess(supabase, planId, user.id)
  if (!plan) {
    return NextResponse.json({ error: "Plan not found" }, { status: 404 })
  }
  if (!isAuthorized) {
    return NextResponse.json({ error: "Access denied" }, { status: 403 })
  }

  const destination =
    typeof plan.destination_name === "string" ? plan.destination_name.trim() : ""

  if (!destination) {
    return NextResponse.json(
      {
        status: "unavailable",
        destination: "",
        days: [],
        message: "No destination configured for this trip.",
      },
      { headers: CACHE_HEADERS }
    )
  }

  try {
    const coords = await geocodeDestination(destination)
    if (!coords) {
      return NextResponse.json(
        {
          status: "unavailable",
          destination,
          days: [],
          message: "Could not locate this destination for weather lookup.",
        },
        { headers: CACHE_HEADERS }
      )
    }

    const forecastUrl =
      `https://api.open-meteo.com/v1/forecast` +
      `?latitude=${encodeURIComponent(String(coords.latitude))}` +
      `&longitude=${encodeURIComponent(String(coords.longitude))}` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max` +
      `&forecast_days=16` +
      `&timezone=auto`

    const forecastRes = await fetch(forecastUrl, {
      signal: AbortSignal.timeout(6000),
      next: { revalidate: 1800 },
    })

    if (!forecastRes.ok) {
      return NextResponse.json(
        {
          status: "unavailable",
          destination,
          days: [],
          message: "Weather service is temporarily unavailable.",
        },
        { headers: CACHE_HEADERS }
      )
    }

    const forecast = await forecastRes.json()
    const daily = forecast?.daily
    const times: unknown[] = Array.isArray(daily?.time) ? daily.time : []
    const codes: unknown[] = Array.isArray(daily?.weather_code) ? daily.weather_code : []
    const maxTemps: unknown[] = Array.isArray(daily?.temperature_2m_max)
      ? daily.temperature_2m_max
      : []
    const minTemps: unknown[] = Array.isArray(daily?.temperature_2m_min)
      ? daily.temperature_2m_min
      : []
    const precipProbs: unknown[] = Array.isArray(daily?.precipitation_probability_max)
      ? daily.precipitation_probability_max
      : []

    if (times.length === 0) {
      return NextResponse.json(
        {
          status: "unavailable",
          destination,
          days: [],
          message: "No forecast data returned for this destination.",
        },
        { headers: CACHE_HEADERS }
      )
    }

    const allDays: WeatherDay[] = []
    for (let i = 0; i < times.length; i += 1) {
      const date = normalizeIsoDate(times[i])
      const tempMax = Number(maxTemps[i])
      const tempMin = Number(minTemps[i])
      if (!date || !Number.isFinite(tempMax) || !Number.isFinite(tempMin)) continue

      const rawCode = Number(codes[i])
      const weatherCode = Number.isFinite(rawCode) ? rawCode : -1
      const rawPrecip = precipProbs[i]
      const precipNum = rawPrecip === null || rawPrecip === undefined ? NaN : Number(rawPrecip)

      allDays.push({
        date,
        weatherCode,
        condition: getWmoCondition(weatherCode),
        tempMin: Math.round(tempMin),
        tempMax: Math.round(tempMax),
        precipitationProbability: Number.isFinite(precipNum) ? Math.round(precipNum) : null,
      })
    }

    const startDate = normalizeIsoDate(plan.start_date)
    const endDate = normalizeIsoDate(plan.end_date) ?? startDate

    if (!startDate) {
      return NextResponse.json(
        {
          status: "ok",
          destination,
          resolvedLocation: coords.resolvedLocation,
          timezone: typeof forecast?.timezone === "string" ? forecast.timezone : undefined,
          days: allDays.slice(0, 5),
        },
        { headers: CACHE_HEADERS }
      )
    }

    const effectiveEnd = endDate && endDate >= startDate ? endDate : startDate
    const matchingDays = allDays.filter(
      (day) => day.date >= startDate && day.date <= effectiveEnd
    )

    if (matchingDays.length === 0) {
      return NextResponse.json(
        {
          status: "out_of_range",
          message: "Forecast available within 16 days of departure.",
          destination,
          resolvedLocation: coords.resolvedLocation,
          days: [],
        },
        { headers: CACHE_HEADERS }
      )
    }

    return NextResponse.json(
      {
        status: "ok",
        destination,
        resolvedLocation: coords.resolvedLocation,
        timezone: typeof forecast?.timezone === "string" ? forecast.timezone : undefined,
        days: matchingDays,
      },
      { headers: CACHE_HEADERS }
    )
  } catch (err) {
    console.error("Weather lookup failed:", err)
    return NextResponse.json(
      {
        status: "unavailable",
        destination,
        days: [],
        message: "Weather service is temporarily unavailable.",
      },
      { headers: CACHE_HEADERS }
    )
  }
}
