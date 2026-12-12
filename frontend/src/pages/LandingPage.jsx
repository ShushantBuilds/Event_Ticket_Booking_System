import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Ticket,
  ArrowRight,
  Lock,
  ShieldCheck,
  RotateCcw,
  Calendar,
  MapPin,
  Users,
  Music,
  Presentation,
  Trophy,
  Sparkles,
  CheckCircle2,
  Menu,
  X,
} from "lucide-react";
import { apiClient } from "../api/client";

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000/api";

const CATEGORIES = [
  {
    name: "Concerts",
    description: "Acoustic sessions, indie nights, and stadium tours.",
    icon: Music,
    badge: "bg-sky-50 text-sky-700 border-sky-200",
  },
  {
    name: "Conferences",
    description: "Engineering summits, workshops, and keynote tracks.",
    icon: Presentation,
    badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  {
    name: "Sports",
    description: "Cricket matches, city marathons, and arena finals.",
    icon: Trophy,
    badge: "bg-amber-50 text-amber-800 border-amber-200",
  },
  {
    name: "Theatre",
    description: "Stage revivals, improv nights, and live standup.",
    icon: Sparkles,
    badge: "bg-rose-50 text-rose-700 border-rose-200",
  },
];

const NAV_LINKS = [
  { label: "Categories", href: "#categories" },
  { label: "How it works", href: "#how-it-works" },
];

// Three quiet promises instead of a wall of technical cards.
const PROMISES = [
  {
    icon: Lock,
    title: "Never oversold",
    detail: "Every booking is locked in the database, even when everyone clicks at once.",
  },
  {
    icon: ShieldCheck,
    title: "Price locked in",
    detail: "Your receipt keeps the price you paid, whatever happens later.",
  },
  {
    icon: RotateCcw,
    title: "Easy cancellations",
    detail: "Cancel before the event starts and your seats go straight back.",
  },
];

const STEPS = [
  {
    step: "01",
    title: "Discover & filter live inventory",
    detail:
      "Search upcoming concerts, conferences, sports, and theatre shows by venue, date range, or budget.",
  },
  {
    step: "02",
    title: "Lock your seats atomically",
    detail:
      "Choose your ticket count and confirm in one click with real-time seat validation and locked-in pricing.",
  },
  {
    step: "03",
    title: "Manage passes effortlessly",
    detail:
      "Track every receipt in My Bookings and cancel any upcoming reservation before start time to release seats.",
  },
];

export function LandingPage() {
  const [healthStatus, setHealthStatus] = useState("checking");
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    let active = true;
    apiClient
      .get("/health")
      .then((res) => {
        if (active && res.data?.status === "ok") setHealthStatus("online");
      })
      .catch(() => {
        if (active) setHealthStatus("offline");
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-slate-900">
      {/* Navbar: floating bar with links and a mobile menu */}
      <header className="sticky top-0 z-30 px-3 pt-3 sm:px-6">
        <div className="mx-auto max-w-6xl rounded-2xl border border-slate-200/90 bg-white/85 shadow-sm shadow-slate-200/50 backdrop-blur-md">
          <div className="flex items-center justify-between px-4 py-2.5 sm:px-5">
            <Link to="/" className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white">
                <Ticket className="h-5 w-5" />
              </span>
              <span className="text-base font-bold tracking-tight text-slate-900">
                EventPulse
              </span>
            </Link>

            <nav className="hidden items-center gap-1 text-sm font-medium text-slate-600 md:flex">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  className="rounded-lg px-3.5 py-2 transition-colors hover:bg-slate-100 hover:text-slate-900"
                >
                  {link.label}
                </a>
              ))}
            </nav>

            <div className="flex items-center gap-2">
              <Link
                to="/login"
                className="hidden rounded-xl px-3.5 py-2 text-sm font-semibold text-slate-700 transition-colors hover:text-slate-900 sm:inline-flex"
              >
                Sign in
              </Link>
              <Link
                to="/register"
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-slate-800"
              >
                <span>Get Started</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <button
                type="button"
                onClick={() => setMenuOpen((open) => !open)}
                aria-label={menuOpen ? "Close menu" : "Open menu"}
                aria-expanded={menuOpen}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-700 transition-colors hover:bg-slate-100 md:hidden"
              >
                {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
            </div>
          </div>

          {menuOpen && (
            <div className="border-t border-slate-100 px-3 py-3 md:hidden">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={() => setMenuOpen(false)}
                  className="block rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  {link.label}
                </a>
              ))}
              <Link
                to="/login"
                className="block rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 sm:hidden"
              >
                Sign in
              </Link>
            </div>
          )}
        </div>
      </header>

      {/* Hero: message on the left, ticket stub on the right */}
      <section className="relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-32 right-0 h-[30rem] w-[30rem] rounded-full bg-emerald-100/70 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-24 top-40 h-72 w-72 rounded-full bg-sky-100/50 blur-3xl"
        />

        <div className="relative mx-auto grid max-w-6xl grid-cols-1 items-center gap-16 px-4 pb-20 pt-14 sm:px-6 lg:grid-cols-12 lg:gap-10 lg:px-8 lg:pb-28 lg:pt-20">
          <div className="lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-emerald-800 shadow-sm">
              <span className="relative flex h-2 w-2">
                {healthStatus === "online" && (
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70" />
                )}
                <span
                  className={`relative inline-flex h-2 w-2 rounded-full ${
                    healthStatus === "offline" ? "bg-slate-300" : "bg-emerald-500"
                  }`}
                />
              </span>
              Live seat booking
            </div>

            <h1 className="mt-6 text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl lg:text-[3.6rem] lg:leading-[1.05]">
              Book live event seats with{" "}
              <span className="relative inline-block text-emerald-600">
                zero overselling.
                <svg
                  aria-hidden="true"
                  viewBox="0 0 300 12"
                  preserveAspectRatio="none"
                  className="absolute -bottom-1.5 left-0 h-2.5 w-full text-emerald-200"
                >
                  <path
                    d="M2 8c60-6 150-8 296-2"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="4"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
            </h1>

            <p className="mt-7 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
              EventPulse is a bright, fast ticket booking desk engineered for high-demand
              releases. Discover upcoming shows, filter by date or budget, and reserve seats
              protected by atomic PostgreSQL transactions.
            </p>

            <div className="mt-9 flex flex-wrap items-center gap-3">
              <Link
                to="/register"
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-slate-900/10 transition-all hover:-translate-y-0.5 hover:bg-slate-800"
              >
                <span>Create Free Account</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/login"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-6 py-3.5 text-sm font-semibold text-slate-800 transition-colors hover:border-slate-300 hover:bg-slate-50"
              >
                <span>Sign In / Try Demo</span>
              </Link>
            </div>

            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-600">
              {["Free to join", "Price-locked receipts", "Free pre-event cancellation"].map(
                (point) => (
                  <li key={point} className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    {point}
                  </li>
                ),
              )}
            </ul>
          </div>

          {/* Ticket stub */}
          <div className="relative lg:col-span-5">
            <div className="relative mx-auto max-w-sm">
              <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl shadow-slate-300/40">
                <div className="h-1.5 bg-emerald-600" />

                <div className="p-6 pb-7">
                  <div className="flex items-center justify-between">
                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                      Sports
                    </span>
                    <span className="font-mono-num text-xs font-medium text-slate-400">
                      SPRT-2027-T20
                    </span>
                  </div>

                  <h2 className="mt-4 text-xl font-bold tracking-tight text-slate-900">
                    Central India T20 Night Cup
                  </h2>

                  <div className="mt-4 space-y-2 text-sm text-slate-600">
                    <div className="flex items-center gap-2">
                      <Calendar className="h-4 w-4 text-slate-400" />
                      <span>Upcoming • Floodlight Match</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <MapPin className="h-4 w-4 text-slate-400" />
                      <span>Holkar Cricket Stadium, Indore</span>
                    </div>
                  </div>
                </div>

                {/* Perforated divider */}
                <div className="relative">
                  <span className="absolute -left-3 -top-3 h-6 w-6 rounded-full border border-slate-200 bg-[#F8F9FA]" />
                  <span className="absolute -right-3 -top-3 h-6 w-6 rounded-full border border-slate-200 bg-[#F8F9FA]" />
                  <div className="mx-6 border-t-2 border-dashed border-slate-200" />
                </div>

                <div className="p-6 pt-5">
                  <div className="flex items-end justify-between">
                    <div>
                      <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                        Per ticket
                      </p>
                      <p className="font-mono-num text-2xl font-bold text-slate-900">
                        ₹1,250.00
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                      <Users className="h-3.5 w-3.5" />
                      Only 8 left
                    </span>
                  </div>

                  <Link
                    to="/login"
                    className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"
                  >
                    <Ticket className="h-4 w-4" />
                    <span>Sign in to Book Seats</span>
                  </Link>
                </div>
              </div>

              {/* Floating receipt chip */}
              <div className="absolute -bottom-6 -left-4 hidden items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-lg shadow-slate-200/70 sm:flex lg:-left-10">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                  <CheckCircle2 className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-xs font-semibold text-slate-900">2 tickets reserved</p>
                  <p className="font-mono-num text-xs text-slate-500">₹2,500.00 • price locked</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Promises: one slim row */}
      <section className="border-y border-slate-200 bg-white">
        <div className="mx-auto grid max-w-6xl grid-cols-1 gap-8 px-4 py-10 sm:px-6 md:grid-cols-3 lg:px-8">
          {PROMISES.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.title} className="flex items-start gap-3.5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                  <Icon className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">{item.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-slate-600">
                    {item.detail}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Categories */}
      <section id="categories" className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:px-8">
        <div className="max-w-xl">
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
            Curated Categories
          </p>
          <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Every live experience, one clean desk
          </h2>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {CATEGORIES.map((category) => {
            const Icon = category.icon;
            return (
              <Link
                key={category.name}
                to="/login"
                className="group rounded-2xl border border-slate-200 bg-white p-6 transition-all hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-lg hover:shadow-slate-200/60"
              >
                <span
                  className={`inline-flex h-11 w-11 items-center justify-center rounded-xl border ${category.badge}`}
                >
                  <Icon className="h-5 w-5" />
                </span>
                <h3 className="mt-5 text-base font-bold text-slate-900 group-hover:text-emerald-700">
                  {category.name}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  {category.description}
                </p>
              </Link>
            );
          })}
        </div>
      </section>

      {/* How it works: open layout, no boxes */}
      <section id="how-it-works" className="border-t border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:px-8">
          <div className="max-w-xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
              Simple Flow
            </p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              From discovery to confirmed seat in three steps
            </h2>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-10 md:grid-cols-3 md:gap-8">
            {STEPS.map((item) => (
              <div key={item.step} className="border-t-2 border-emerald-600 pt-5">
                <span className="font-mono-num text-sm font-bold text-emerald-700">
                  {item.step}
                </span>
                <h3 className="mt-3 text-base font-bold text-slate-900">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  {item.detail}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Closing call to action */}
      <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:px-8">
        <div className="rounded-3xl border border-emerald-100 bg-emerald-50/70 px-6 py-12 text-center sm:px-12">
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Ready to reserve your next seat?
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600 sm:text-base">
            Register in seconds or sign in with the seeded Attendee and Admin demo accounts.
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/register"
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"
            >
              <span>Create Account</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/login"
              className="rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50"
            >
              Sign in
            </Link>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 py-6 text-xs text-slate-500 sm:flex-row sm:px-6 lg:px-8">
          <p className="font-medium text-slate-700">
            EventPulse — Built with Django, PostgreSQL, React &amp; Tailwind CSS
          </p>
          <div className="flex items-center gap-5">
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`h-2 w-2 rounded-full ${
                  healthStatus === "online"
                    ? "bg-emerald-500"
                    : healthStatus === "checking"
                      ? "animate-pulse bg-amber-400"
                      : "bg-slate-300"
                }`}
              />
              {healthStatus === "online"
                ? "All systems online"
                : healthStatus === "checking"
                  ? "Checking status"
                  : "Status unavailable"}
            </span>
            <a
              href={`${API_BASE_URL}/docs`}
              target="_blank"
              rel="noreferrer"
              className="hover:text-slate-900"
            >
              API Docs
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}