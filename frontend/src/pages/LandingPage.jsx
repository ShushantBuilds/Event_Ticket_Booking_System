import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Ticket,
  ArrowRight,
  Lock,
  ShieldCheck,
  RotateCcw,
  SlidersHorizontal,
  Calendar,
  MapPin,
  Users,
  CheckCircle2,
  Music,
  Presentation,
  Trophy,
  Sparkles,
  ExternalLink,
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

const ENGINEERING_PILLARS = [
  {
    icon: Lock,
    title: "Zero-Oversell Row Locking",
    description:
      "Every booking executes inside an atomic PostgreSQL transaction with SELECT FOR UPDATE row locks—preventing double-bookings even under flash-sale concurrency.",
    tag: "PostgreSQL ACID",
  },
  {
    icon: ShieldCheck,
    title: "Snapshotted Ticket Receipts",
    description:
      "Confirmed orders freeze the exact unit price at booking time so later event price updates never rewrite historical user receipts.",
    tag: "Decimal Precision",
  },
  {
    icon: RotateCcw,
    title: "Idempotent Seat Recovery",
    description:
      "Pre-event cancellations are owner-verified, single-use, and atomically return seats back to live inventory for the next attendee.",
    tag: "Safe Cancellations",
  },
  {
    icon: SlidersHorizontal,
    title: "Indexed Multi-Filter Search",
    description:
      "Filter upcoming events by name, venue, category, date window, or price range backed by composite PostgreSQL indexes and scoped rate throttling.",
    tag: "High-Load Ready",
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

  useEffect(() => {
    let active = true;
    apiClient
      .get("/health")
      .then((res) => {
        if (active && res.data?.status === "ok") {
          setHealthStatus("online");
        }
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
      {/* Sticky Minimal Public Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5 sm:px-6 lg:px-8">
          <Link to="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-600 text-white shadow-xs">
              <Ticket className="h-5 w-5" />
            </span>
            <div>
              <span className="text-base font-bold tracking-tight text-slate-900">
                EventPulse
              </span>
              <span className="hidden text-[11px] font-medium text-slate-500 sm:block">
                Event Ticket Booking
              </span>
            </div>
          </Link>

          <nav className="hidden items-center gap-7 text-sm font-medium text-slate-600 md:flex">
            <a href="#categories" className="transition-colors hover:text-slate-900">
              Categories
            </a>
            <a href="#architecture" className="transition-colors hover:text-slate-900">
              Engineered for Load
            </a>
            <a href="#how-it-works" className="transition-colors hover:text-slate-900">
              How It Works
            </a>
            <a
              href={`${API_BASE_URL}/docs`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 transition-colors hover:text-slate-900"
            >
              <span>API Docs</span>
              <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <Link
              to="/login"
              className="rounded-xl px-3.5 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900"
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
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-slate-200 bg-white">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(#e2e8f0_1px,transparent_1px)] [background-size:24px_24px] opacity-60"
        />
        <div className="relative mx-auto grid max-w-7xl grid-cols-1 items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-12 lg:px-8 lg:py-24">
          {/* Left Copy */}
          <div className="lg:col-span-7">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs">
              <span
                className={`h-2 w-2 rounded-full ${
                  healthStatus === "online"
                    ? "bg-emerald-500"
                    : healthStatus === "checking"
                      ? "animate-pulse bg-amber-400"
                      : "bg-slate-300"
                }`}
              />
              <span>
                {healthStatus === "online"
                  ? "API & PostgreSQL Connected • Live Seat Locking Active"
                  : healthStatus === "checking"
                    ? "Checking live booking engine status..."
                    : "Row-Locked Event Ticketing Engine"}
              </span>
            </div>

            <h1 className="text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl lg:text-[3.35rem] lg:leading-[1.08]">
              Book live event seats with{" "}
              <span className="text-emerald-600">zero overselling.</span>
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
              EventPulse is a bright, fast ticket booking desk engineered for high-demand
              releases. Discover upcoming shows, filter by date or budget, and reserve seats
              protected by atomic PostgreSQL transactions.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                to="/register"
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-slate-800"
              >
                <span>Create Free Account</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/login"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-800 transition-colors hover:border-slate-300 hover:bg-slate-50"
              >
                <span>Sign In / Try Demo</span>
              </Link>
            </div>

            <div className="mt-10 grid max-w-lg grid-cols-3 gap-4 border-t border-slate-200/80 pt-6">
              <div>
                <p className="font-mono-num text-xl font-bold text-slate-900">100%</p>
                <p className="mt-0.5 text-xs text-slate-500">ACID seat accuracy</p>
              </div>
              <div>
                <p className="font-mono-num text-xl font-bold text-slate-900">60+</p>
                <p className="mt-0.5 text-xs text-slate-500">TDD &amp; race tests</p>
              </div>
              <div>
                <p className="font-mono-num text-xl font-bold text-slate-900">&lt;1s</p>
                <p className="mt-0.5 text-xs text-slate-500">Instant seat release</p>
              </div>
            </div>
          </div>

          {/* Right Live Ticket Desk Preview Card */}
          <div className="lg:col-span-5">
            <div className="rounded-3xl border border-slate-200 bg-[#F8F9FA] p-4 shadow-sm sm:p-5">
              <div className="mb-3 flex items-center justify-between px-1">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Live Booking Desk Preview
                </span>
                <span className="font-mono-num rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                  SELECT FOR UPDATE
                </span>
              </div>

              {/* Featured Event Card Mock */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
                <div className="mb-3 flex items-center justify-between">
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                    Sports
                  </span>
                  <span className="font-mono-num text-xs font-medium text-slate-400">
                    SPRT-2027-T20
                  </span>
                </div>

                <h2 className="text-lg font-bold text-slate-900">
                  Central India T20 Night Cup
                </h2>

                <div className="mt-3 space-y-1.5 text-sm text-slate-600">
                  <div className="flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-slate-400" />
                    <span>Upcoming • Floodlight Match</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-slate-400" />
                    <span>Holkar Cricket Stadium, Indore</span>
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4">
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                      Per ticket
                    </p>
                    <p className="font-mono-num text-lg font-bold text-slate-900">
                      ₹1,250.00
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
                    <Users className="h-3.5 w-3.5" />
                    Only 8 left
                  </span>
                </div>

                <Link
                  to="/login"
                  className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800"
                >
                  <Ticket className="h-4 w-4" />
                  <span>Sign in to Book Seats</span>
                </Link>
              </div>

              {/* Confirmed Receipt Strip */}
              <div className="mt-3 flex items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-3">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                  <div>
                    <p className="text-xs font-semibold text-emerald-950">
                      Price-locked receipt issued
                    </p>
                    <p className="text-[11px] text-emerald-700">
                      2 tickets reserved • Free pre-event cancellation
                    </p>
                  </div>
                </div>
                <span className="font-mono-num text-sm font-bold text-emerald-900">
                  ₹2,500.00
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Categories Strip */}
      <section id="categories" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
              Curated Categories
            </p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
              Every live experience, one clean desk
            </h2>
          </div>
          <Link
            to="/login"
            className="inline-flex items-center gap-1 text-sm font-semibold text-slate-700 hover:text-slate-900"
          >
            <span>Explore live schedule</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {CATEGORIES.map((category) => {
            const Icon = category.icon;
            return (
              <Link
                key={category.name}
                to="/login"
                className="group rounded-2xl border border-slate-200 bg-white p-5 transition-all hover:border-slate-300 hover:shadow-xs"
              >
                <span
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border ${category.badge}`}
                >
                  <Icon className="h-5 w-5" />
                </span>
                <h3 className="mt-4 text-base font-bold text-slate-900 group-hover:text-emerald-700">
                  {category.name}
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">
                  {category.description}
                </p>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Architecture / High-Load Section */}
      <section
        id="architecture"
        className="border-y border-slate-200 bg-white py-16 sm:py-20"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
              Engineered for Contention
            </p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Built like a production ticketing backend
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 sm:text-base">
              Ticket drops break naive CRUD apps. EventPulse pairs a clean React + Tailwind
              workspace with strict PostgreSQL locking, check constraints, and multi-threaded
              race-condition tests.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-2">
            {ENGINEERING_PILLARS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="rounded-2xl border border-slate-200 bg-[#F8F9FA] p-6"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-900">
                      <Icon className="h-5 w-5" />
                    </span>
                    <span className="font-mono-num rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                      {item.tag}
                    </span>
                  </div>
                  <h3 className="mt-4 text-base font-bold text-slate-900">
                    {item.title}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                    {item.description}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="text-center">
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
            Simple Flow
          </p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            From discovery to confirmed seat in three steps
          </h2>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-3">
          {STEPS.map((item) => (
            <div
              key={item.step}
              className="rounded-2xl border border-slate-200 bg-white p-6"
            >
              <span className="font-mono-num inline-flex rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700">
                STEP {item.step}
              </span>
              <h3 className="mt-4 text-base font-bold text-slate-900">{item.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                {item.detail}
              </p>
            </div>
          ))}
        </div>

        {/* Bottom CTA Card */}
        <div className="mt-14 rounded-3xl border border-slate-200 bg-white p-8 shadow-2xs sm:p-10">
          <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                Ready to reserve your next seat?
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Register in seconds or sign in with the seeded Attendee and Admin demo
                accounts.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link
                to="/login"
                className="rounded-xl border border-slate-200 bg-slate-50 px-5 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-100"
              >
                Sign in
              </Link>
              <Link
                to="/register"
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"
              >
                <span>Create Account</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 py-6 text-xs text-slate-500 sm:flex-row sm:px-6 lg:px-8">
          <p className="font-medium text-slate-700">
            EventPulse — Built with Django, PostgreSQL, React &amp; Tailwind CSS
          </p>
          <div className="flex items-center gap-5">
            <a
              href={`${API_BASE_URL}/docs`}
              target="_blank"
              rel="noreferrer"
              className="hover:text-slate-900"
            >
              Swagger API Docs
            </a>
            <Link to="/login" className="hover:text-slate-900">
              Sign in
            </Link>
            <Link to="/register" className="hover:text-slate-900">
              Register
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}