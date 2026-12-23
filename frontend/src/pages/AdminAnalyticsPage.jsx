import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  RefreshCw,
  Ticket,
  TrendingUp,
  Ban,
} from "lucide-react";
import {
  downloadEventAttendeesCsv,
  fetchAdminAnalytics,
} from "../api/analytics";
import { extractApiError } from "../api/client";
import { formatCurrency, formatEventDate } from "../utils/formatters";

export function AdminAnalyticsPage() {
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exportFilter, setExportFilter] = useState("confirmed");
  const [exportingId, setExportingId] = useState(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await fetchAdminAnalytics();
      setAnalytics(data);
    } catch (err) {
      setError(extractApiError(err, "Failed to load analytics dashboard."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const handleExportCsv = async (ev) => {
    setExportingId(ev.id);
    setError("");
    try {
      await downloadEventAttendeesCsv(ev.id, ev.event_code, exportFilter);
    } catch (err) {
      setError(extractApiError(err, "Could not export attendee CSV."));
    } finally {
      setExportingId(null);
    }
  };

  const summary = analytics?.summary;
  const categories = analytics?.category_breakdown || [];
  const events = analytics?.event_performance || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Admin Analytics &amp; Exports
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Real-time revenue, refund liability, seat occupancy, and downloadable
            guest lists computed directly from PostgreSQL.
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={loadAnalytics}
          className="inline-flex items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 sm:self-auto"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {loading && !analytics ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[...Array(4)].map((_, idx) => (
            <div
              key={idx}
              className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
            />
          ))}
        </div>
      ) : (
        summary && (
          <>
            {/* Top Financial & Operational KPI Grid */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-5">
                <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-emerald-800">
                  <span>Net Revenue</span>
                  <TrendingUp className="h-4 w-4 text-emerald-600" />
                </div>
                <p className="font-mono-num mt-2 text-2xl font-bold text-emerald-950">
                  {formatCurrency(summary.net_revenue)}
                </p>
                <p className="mt-1 text-xs text-emerald-800/80">
                  Gross {formatCurrency(summary.gross_revenue)} &middot; Fees{" "}
                  {formatCurrency(summary.cancellation_fees_retained)}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <span>Tickets Sold</span>
                  <Ticket className="h-4 w-4 text-slate-400" />
                </div>
                <p className="font-mono-num mt-2 text-2xl font-bold text-slate-900">
                  {summary.tickets_sold}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {summary.confirmed_bookings} confirmed &middot;{" "}
                  {summary.cancellation_rate_pct}% cancel rate
                </p>
              </div>

              <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-5">
                <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-amber-800">
                  <span>Pending Refunds</span>
                  <Clock className="h-4 w-4 text-amber-600" />
                </div>
                <p className="font-mono-num mt-2 text-2xl font-bold text-amber-950">
                  {formatCurrency(summary.refunds_pending)}
                </p>
                <div className="mt-1 flex items-center justify-between text-xs text-amber-800">
                  <span>{summary.pending_refund_count} awaiting release</span>
                  {summary.pending_refund_count > 0 && (
                    <Link
                      to="/admin/refunds"
                      className="font-semibold underline hover:text-amber-950"
                    >
                      Review
                    </Link>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <span>Gate Check-In</span>
                  <CheckCircle2 className="h-4 w-4 text-indigo-600" />
                </div>
                <p className="font-mono-num mt-2 text-2xl font-bold text-slate-900">
                  {summary.check_in_rate_pct}%
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {summary.checked_in_tickets} guest(s) admitted &middot;{" "}
                  {formatCurrency(summary.refunds_released)} refunded
                </p>
              </div>
            </div>

            {/* Category Revenue Share */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-slate-500" />
                  <h2 className="text-base font-bold text-slate-900">
                    Revenue by Category
                  </h2>
                </div>
                <span className="text-xs text-slate-500">
                  {summary.active_upcoming_events} active upcoming &middot;{" "}
                  {summary.cancelled_events} cancelled
                </span>
              </div>

              {categories.length === 0 ? (
                <p className="mt-4 text-sm text-slate-500">
                  No category data yet.
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {categories.map((cat) => (
                    <div key={cat.category} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold capitalize text-slate-800">
                          {cat.category}{" "}
                          <span className="font-normal text-slate-400">
                            ({cat.events_count}{" "}
                            {cat.events_count === 1 ? "event" : "events"} &middot;{" "}
                            {cat.tickets_sold} tickets)
                          </span>
                        </span>
                        <span className="font-mono-num font-semibold text-slate-900">
                          {formatCurrency(cat.net_revenue)} ({cat.revenue_share_pct}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-emerald-600 transition-all"
                          style={{
                            width: `${Math.min(100, Math.max(2, cat.revenue_share_pct))}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Per-Event Performance & CSV Guest List Export */}
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
              <div className="flex flex-col justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Event Performance &amp; Attendee CSV Export
                  </h2>
                  <p className="text-xs text-slate-500">
                    Download guest lists with pass codes and check-in timestamps.
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <label
                    htmlFor="csv-status-filter"
                    className="font-semibold text-slate-600"
                  >
                    CSV scope:
                  </label>
                  <select
                    id="csv-status-filter"
                    value={exportFilter}
                    onChange={(e) => setExportFilter(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-slate-400 focus:outline-none"
                  >
                    <option value="confirmed">Confirmed guests</option>
                    <option value="cancelled">Cancelled bookings</option>
                    <option value="all">All bookings</option>
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-5 py-3">Event</th>
                      <th className="px-5 py-3">Occupancy</th>
                      <th className="px-5 py-3">Checked In</th>
                      <th className="px-5 py-3">Net Revenue</th>
                      <th className="px-5 py-3 text-right">Guest List</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {events.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-5 py-10 text-center text-slate-500"
                        >
                          No events found yet.
                        </td>
                      </tr>
                    ) : (
                      events.map((ev) => (
                        <tr key={ev.id} className="hover:bg-slate-50/70">
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-2">
                              <span className="font-mono-num text-xs text-slate-400">
                                {ev.event_code}
                              </span>
                              {ev.status === "cancelled" && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                                  <Ban className="h-3 w-3" />
                                  Cancelled
                                </span>
                              )}
                            </div>
                            <p className="font-semibold text-slate-900">
                              {ev.name}
                            </p>
                            <p className="text-xs text-slate-500">
                              {formatEventDate(ev.date_time)} &middot; {ev.venue}
                            </p>
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="w-36 space-y-1">
                              <div className="flex justify-between text-xs">
                                <span className="font-mono-num font-semibold text-slate-800">
                                  {ev.tickets_sold}/{ev.total_capacity}
                                </span>
                                <span className="font-mono-num text-slate-500">
                                  {ev.occupancy_pct}%
                                </span>
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className="h-full rounded-full bg-slate-900"
                                  style={{
                                    width: `${Math.min(100, ev.occupancy_pct)}%`,
                                  }}
                                />
                              </div>
                            </div>
                          </td>
                          <td className="font-mono-num px-5 py-3.5 text-xs font-semibold text-slate-700">
                            {ev.checked_in_tickets} / {ev.tickets_sold}
                          </td>
                          <td className="px-5 py-3.5">
                            <p className="font-mono-num font-semibold text-slate-900">
                              {formatCurrency(ev.net_revenue)}
                            </p>
                            {Number(ev.refunds_total) > 0 && (
                              <p className="font-mono-num text-[11px] text-rose-600">
                                &minus; {formatCurrency(ev.refunds_total)} refunded
                              </p>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <button
                              type="button"
                              disabled={exportingId === ev.id}
                              onClick={() => handleExportCsv(ev)}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                            >
                              <Download className="h-3.5 w-3.5" />
                              {exportingId === ev.id ? "Exporting..." : "CSV"}
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )
      )}
    </div>
  );
}