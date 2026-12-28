"use client"

import React, { useEffect, useMemo, useRef, useState } from "react"
import L from "leaflet"
import { MapPin } from "lucide-react"
import { useTheme } from "next-themes"

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

function hasValidCoordinates(item: any): boolean {
  const lat = Number(item?.lat)
  const lng = Number(item?.lng)
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) > 0.001 &&
    Math.abs(lng) > 0.001
  )
}

function normalizeDayNumber(value: unknown): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 1
}

// Re-wire default Leaflet marker assets to avoid Next.js module path bundling bugs
delete (L.Icon.Default.prototype as any)._getIconUrl
L.Icon.Default.mergeOptions({
  iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
})

interface MapComponentProps {
  items: any[]
  planDestination: string
}

const dayColors = [
  "#16795A", // Day 1: Planora Teal
  "#2563EB", // Day 2: Royal Blue
  "#EA580C", // Day 3: Vivid Orange
  "#7C3AED", // Day 4: Deep Violet
  "#DB2777", // Day 5: Pink Magenta
  "#059669", // Day 6: Emerald Green
  "#4F46E5", // Day 7: Indigo
]

export function MapComponent({ items, planDestination }: MapComponentProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerGroupRef = useRef<L.LayerGroup | null>(null)
  const tileLayerRef = useRef<L.TileLayer | null>(null)
  const { resolvedTheme } = useTheme()
  const [selectedDay, setSelectedDay] = useState<"all" | number>("all")

  // 1. Filter out only items that have valid geocoded lat & lng coordinates
  const geocodedItems = useMemo(
    () => (Array.isArray(items) ? items.filter(hasValidCoordinates) : []),
    [items]
  )

  // Derive unique sorted day numbers from items with valid coordinates
  const availableDays = useMemo(() => {
    const daySet = new Set<number>()
    geocodedItems.forEach((item) => {
      daySet.add(normalizeDayNumber(item.day_number))
    })
    return Array.from(daySet).sort((a, b) => a - b)
  }, [geocodedItems])

  // Filter markers/routes based on the active day pill
  const filteredItems = useMemo(() => {
    if (selectedDay === "all") return geocodedItems
    return geocodedItems.filter(
      (item) => normalizeDayNumber(item.day_number) === selectedDay
    )
  }, [geocodedItems, selectedDay])

  // Keep refs for initial map setup so the map instance mounts only once
  const initialGeocodedRef = useRef(geocodedItems)
  const initialThemeRef = useRef(resolvedTheme)

  useEffect(() => {
    if (!mapContainerRef.current) return

    let initialCenter: [number, number] = [20.5937, 78.9629] // Default: India
    let initialZoom = 5

    const initialItems = initialGeocodedRef.current
    if (initialItems.length > 0) {
      const sumLat = initialItems.reduce((acc, i) => acc + Number(i.lat), 0)
      const sumLng = initialItems.reduce((acc, i) => acc + Number(i.lng), 0)
      initialCenter = [sumLat / initialItems.length, sumLng / initialItems.length]
      initialZoom = 13
    }

    // 2. Initialize Leaflet Map
    const map = L.map(mapContainerRef.current, {
      center: initialCenter,
      zoom: initialZoom,
      zoomControl: true,
    })

    mapRef.current = map

    // Render CartoDB Voyager maps or Dark Matter based on active theme
    const tileUrl =
      initialThemeRef.current === "dark"
        ? "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
        : "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png"

    const tileLayer = L.tileLayer(tileUrl, {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
      maxZoom: 20,
    }).addTo(map)

    tileLayerRef.current = tileLayer

    // Layer Group to easily clean/replace pins on hot re-renders or day filter changes
    const layerGroup = L.layerGroup().addTo(map)
    layerGroupRef.current = layerGroup

    return () => {
      map.remove()
      mapRef.current = null
      layerGroupRef.current = null
      tileLayerRef.current = null
    }
  }, [])

  // 3. React to live itinerary updates and day filter changes
  useEffect(() => {
    const map = mapRef.current
    const layerGroup = layerGroupRef.current
    if (!map || !layerGroup) return

    // Clean old markers and lines
    layerGroup.clearLayers()

    if (filteredItems.length === 0) return

    const bounds = L.latLngBounds([])

    // Group items by day to draw paths
    const itemsByDay: Record<number, any[]> = {}
    const coordsMap = new Map<string, number>()

    filteredItems.forEach((item) => {
      const day = normalizeDayNumber(item.day_number)
      const lat = Number(item.lat)
      const lng = Number(item.lng)

      // Coordinate collision signature key
      const coordKey = `${lat.toFixed(5)},${lng.toFixed(5)}`
      const count = coordsMap.get(coordKey) || 0
      coordsMap.set(coordKey, count + 1)

      let displayLat = lat
      let displayLng = lng

      // Shift overlapping markers slightly to keep them individually readable
      if (count > 0) {
        const angle = (count * 2 * Math.PI) / 8
        const radius = 0.00018 // ~20 meters dispersion radius
        displayLat += Math.sin(angle) * radius
        displayLng += Math.cos(angle) * radius
      }

      // Add to group for path tracing (using shifted coordinates for visual alignment)
      const adjustedItem = { ...item, displayLat, displayLng }
      if (!itemsByDay[day]) itemsByDay[day] = []
      itemsByDay[day].push(adjustedItem)

      // Add custom numbered marker
      const markerColor = dayColors[(day - 1) % dayColors.length]

      const safeDay = Number.isFinite(Number(day)) ? Number(day) : 1
      const safeTimeOfDay = String(item.time_of_day ?? "")
      const timeInitial = safeTimeOfDay.substring(0, 1)
      const safeTitle = escapeHtml(item.title)
      const safeDescription = escapeHtml(item.description || "")
      const safeLocationName = escapeHtml(item.location_name || "")
      const safeTimeLabel = escapeHtml(safeTimeOfDay)
      const encodedLocation = encodeURIComponent(String(item.location_name || ""))

      const customMarkerHtml = `
        <div class="relative flex items-center justify-center w-8 h-8 rounded-full border-2 border-white shadow-md text-white font-black text-xs cursor-pointer hover:scale-110 transition-transform duration-200" style="background-color: ${markerColor};">
          ${safeDay}.${escapeHtml(timeInitial)}
        </div>
      `

      const customIcon = L.divIcon({
        html: customMarkerHtml,
        className: "custom-leaflet-icon",
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      })

      L.marker([displayLat, displayLng], { icon: customIcon })
        .bindPopup(
          `
          <div class="p-2.5 space-y-1.5 max-w-[220px]">
            <div class="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
              <span class="px-2 py-0.5 rounded-full text-white" style="background-color: ${markerColor}">Day ${safeDay}</span>
              <span>${safeTimeLabel}</span>
            </div>
            <h4 class="font-extrabold text-sm text-slate-900 dark:text-white mt-1">${safeTitle}</h4>
            <p class="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">${safeDescription}</p>
            <div class="flex items-center justify-between gap-1 text-[10px] font-semibold text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800">
              <span class="inline-block truncate">📍 ${safeLocationName}</span>
              <a 
                href="https://www.google.com/maps/search/?api=1&query=${encodedLocation}"
                target="_blank"
                rel="noopener noreferrer"
                class="text-indigo-500 hover:text-indigo-600 font-extrabold ml-2 flex items-center gap-0.5 shrink-0"
              >
                Directions ↗
              </a>
            </div>
          </div>
        `,
          { closeButton: false }
        )
        .addTo(layerGroup)

      bounds.extend([displayLat, displayLng])
    })

    // Draw connecting paths (Polylines) for each filtered day when there are at least 2 points
    Object.entries(itemsByDay).forEach(([dayNum, dayItems]) => {
      const day = Number(dayNum)
      const sortedDayItems = [...dayItems].sort(
        (a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0)
      )

      if (sortedDayItems.length >= 2) {
        const polylineCoords = sortedDayItems.map(
          (item) => [item.displayLat, item.displayLng] as [number, number]
        )
        const polylineColor = dayColors[(day - 1) % dayColors.length]

        L.polyline(polylineCoords, {
          color: polylineColor,
          weight: 4,
          opacity: 0.85,
          dashArray: "8, 8",
          lineJoin: "round",
        }).addTo(layerGroup)
      }
    })

    // Fit map bounds to the currently filtered markers without over-zooming single points
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15 })
    }
  }, [filteredItems])

  // 4. Update tile layer dynamically on theme toggle
  useEffect(() => {
    if (tileLayerRef.current) {
      const tileUrl =
        resolvedTheme === "dark"
          ? "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
          : "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png"
      tileLayerRef.current.setUrl(tileUrl)
    }
  }, [resolvedTheme])

  const stopCount = filteredItems.length
  const stopCountLabel = `${stopCount} ${stopCount === 1 ? "stop" : "stops"}`
  const isEmptySelectedDay =
    geocodedItems.length > 0 && selectedDay !== "all" && filteredItems.length === 0

  return (
    <div className="space-y-3">
      {/* Interactive Day Filter Pills & Stop Count */}
      {geocodedItems.length > 0 && (
        <div className="flex items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Filter map stops by day"
            className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5 min-w-0"
          >
            <button
              type="button"
              onClick={() => setSelectedDay("all")}
              aria-pressed={selectedDay === "all"}
              className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer border ${
                selectedDay === "all"
                  ? "bg-[#16795A] text-white border-[#16795A] shadow-sm"
                  : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
            >
              All
            </button>
            {availableDays.map((dayNum) => {
              const isActive = selectedDay === dayNum
              const dotColor = dayColors[(dayNum - 1) % dayColors.length]
              return (
                <button
                  key={dayNum}
                  type="button"
                  onClick={() => setSelectedDay(dayNum)}
                  aria-pressed={isActive}
                  className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer border ${
                    isActive
                      ? "text-white border-transparent shadow-sm"
                      : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800"
                  }`}
                  style={isActive ? { backgroundColor: dotColor } : undefined}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: isActive ? "#ffffff" : dotColor }}
                    aria-hidden="true"
                  />
                  Day {dayNum}
                </button>
              )
            })}
          </div>

          <span
            aria-live="polite"
            className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700"
          >
            <MapPin className="w-3.5 h-3.5 text-[#16795A] dark:text-teal-400" aria-hidden="true" />
            {stopCountLabel}
          </span>
        </div>
      )}

      <div className="relative w-full h-[500px] rounded-[2rem] overflow-hidden border border-slate-100 dark:border-slate-800 shadow-md">
        {/* Absolute Leaflet Map */}
        <div
          ref={mapContainerRef}
          aria-label={planDestination ? `Interactive route map for ${planDestination}` : "Interactive route map"}
          className="w-full h-full z-10"
        />

        {/* Empty-Day Pill Overlay when selected day has no geocoded stops */}
        {isEmptySelectedDay && (
          <div className="pointer-events-none absolute inset-x-0 top-4 z-[999] flex justify-center px-4">
            <div className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-white/95 dark:bg-slate-900/95 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 shadow-md border border-slate-200 dark:border-slate-700 backdrop-blur-sm">
              <MapPin className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              <span>No geocoded stops for Day {selectedDay}</span>
              <button
                type="button"
                onClick={() => setSelectedDay("all")}
                className="ml-1 font-bold text-[#16795A] dark:text-teal-400 hover:underline cursor-pointer"
              >
                Show all
              </button>
            </div>
          </div>
        )}

        {/* Empty State Overlay */}
        {geocodedItems.length === 0 && (
          <div className="absolute inset-0 bg-slate-50/90 dark:bg-slate-950/95 backdrop-blur-sm z-[999] flex flex-col items-center justify-center p-6 text-center pointer-events-auto">
            <div className="w-16 h-16 rounded-full bg-teal-50 dark:bg-teal-950/20 text-[#16795A] flex items-center justify-center mb-4">
              <MapPin className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100">No Geolocated Items</h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 max-w-sm mt-1">
              Itinerary items generated by Plabot or added with real locations (e.g. geocoded names) will automatically populate on this interactive route map.
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
