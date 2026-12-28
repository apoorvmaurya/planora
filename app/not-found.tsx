import Link from "next/link"
import { Compass, Home, LayoutDashboard, Sparkles } from "lucide-react"
import { Button } from "@/components/ui/button"

export default function NotFound() {
  return (
    <main className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center px-6 py-16 transition-colors">
      <div className="w-full max-w-lg text-center space-y-8 bg-white/80 dark:bg-slate-900/70 backdrop-blur-xl border border-slate-200 dark:border-slate-800 rounded-3xl p-8 sm:p-12 shadow-xl">
        <div className="space-y-4">
          <Link
            href="/"
            className="inline-block text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white"
          >
            Plan<span className="text-[#16795A]">ora</span>
          </Link>
          <div className="w-16 h-16 mx-auto rounded-2xl bg-[#16795A]/10 border border-[#16795A]/25 flex items-center justify-center text-[#16795A]">
            <Compass className="w-8 h-8" aria-hidden="true" />
          </div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#16795A]">
            404 — Route Not Found
          </p>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Looks like this stop isn&apos;t on the itinerary
          </h1>
          <p className="text-sm sm:text-base text-slate-500 dark:text-slate-400 leading-relaxed">
            The page you&apos;re looking for may have moved, expired, or never existed. Let&apos;s get your trip back on track.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Link href="/" className="w-full sm:w-auto">
            <Button className="w-full bg-[#16795A] hover:bg-[#115E46] text-white font-bold rounded-xl px-5 h-11 gap-2">
              <Home className="w-4 h-4" aria-hidden="true" />
              Home
            </Button>
          </Link>
          <Link href="/demo" className="w-full sm:w-auto">
            <Button variant="outline" className="w-full rounded-xl px-5 h-11 gap-2 font-semibold border-slate-200 dark:border-slate-700">
              <Sparkles className="w-4 h-4 text-[#16795A]" aria-hidden="true" />
              Try Demo
            </Button>
          </Link>
          <Link href="/dashboard" className="w-full sm:w-auto">
            <Button variant="outline" className="w-full rounded-xl px-5 h-11 gap-2 font-semibold border-slate-200 dark:border-slate-700">
              <LayoutDashboard className="w-4 h-4" aria-hidden="true" />
              Dashboard
            </Button>
          </Link>
        </div>
      </div>
    </main>
  )
}
