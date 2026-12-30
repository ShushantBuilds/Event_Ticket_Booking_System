import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Calendar,
  CalendarPlus,
  MapPin,
  Ticket,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  ReceiptText,
  Info,
  ShieldCheck,
  Clock,
  Wallet,
  X,
  QrCode,
} from "lucide-react";
import { cancelBooking, fetchMyBookings } from "../api/bookings";
import { extractApiError } from "../api/client";
import { formatCurrency, formatEventDate } from "../utils/formatters";
import { downloadBookingIcs } from "../utils/calendar";
import { ETicketModal } from "../components/ETicketModal";

const SUBTABS = [
  { id: "confirmed", label: "Confirmed", icon: CheckCircle2 },
  { id: "cancelled", label: "Cancelled", icon: XCircle },
  { id: "refunds", label: "My Refunds", icon: Wallet },
];

const REFUND_STATUS_STYLES = {
  processed: "border-emerald-200 bg-emerald-50 text-emerald-700",
  pending: "border-amber-200 bg-amber-50 text-amber-800",
  failed: "border-rose-200 bg-rose-50 text-rose-700",
  not_applicable: "border-slate-200 bg-slate-100 text-slate-600",
};

const REFUND_STATUS_LABELS = {
  processed: "Refund Released",
  pending: "Pending Admin Release",
  failed: "Refund Failed",
  not_applicable: "No Refund",
};

export function MyBookingsPage() {
  const [activeTab, setActiveTab] = useState("confirmed");
  const [bookings, setBookings] = useState([]);
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [hasPrev, setHasPrev] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [showPolicy, setShowPolicy] = useState(false);
  const [selectedBooking, setSelectedBooking] = useState(null);
  const [ticketBooking, setTicketBooking] = useState(null);
  const [cancellingId, setCancellingId] = useState(null);

  const loadBookings = useCallback(async (targetPage, targetTab) => {
    setLoading(true);
    setError("");
    try {
      const data = await fetchMyBookings(targetPage, targetTab);
      setBookings(data.results || []);
      setHasNext(Boolean(data.next));
      setHasPrev(Boolean(data.previous));
    } catch (err) {
      setError(extractApiError(err, "Failed to load your bookings."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBookings(page, activeTab);
  }, [page, activeTab, loadBookings]);

  const handleTabChange = (tabId) => {
    if (tabId === activeTab) return;
    setActiveTab(tabId);
    setPage(1);
    setError("");
  };

  const handleConfirmCancel = async () => {
    if (!selectedBooking) return;

    const booking = selectedBooking;
    setCancellingId(booking.id);
    setError("");
    setFeedback("");
    try {
      const updated = await cancelBooking(booking.id);
      setBookings((prev) =>
        activeTab === "confirmed"
          ? prev.filter((item) => item.id !== booking.id)
          : prev.map((item) => (item.id === booking.id ? updated : item))
      );
      setSelectedBooking(null);

      const refunded = Number(updated.refund_amount || 0);
      const charge = Number(updated.cancellation_charge || 0);

      if (refunded > 0) {
        setFeedback(
          `Cancelled ${booking.tickets} ticket(s) for "${booking.event.name}". ` +
            `Your refund of ${formatCurrency(updated.refund_amount)} ` +
            `(${Number(updated.refund_percentage)}%) is pending admin release` +
            (charge > 0
              ? ` after a ${formatCurrency(updated.cancellation_charge)} cancellation fee.`
              : ".") +
            ` Track its status in the "My Refunds" tab.`
        );
      } else {
        setFeedback(
          `Cancelled ${booking.tickets} ticket(s) for "${booking.event.name}". ` +
            `No refund applies (${updated.refund_reason || "non-refundable window"}); ` +
            `your seats have been released.`
        );
      }
    } catch (err) {
      setError(extractApiError(err, "Could not cancel booking."));
      setSelectedBooking(null);
    } finally {
      setCancellingId(null);
    }
  };

  const pendingRefundTotal = bookings
    .filter((b) => b.refund_status === "pending")
    .reduce((sum, b) => sum + Number(b.refund_amount || 0), 0);

  const releasedRefundTotal = bookings
    .filter((b) => b.refund_status === "processed")
    .reduce((sum, b) => sum + Number(b.refund_amount || 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            My Bookings
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage confirmed passes, review cancellations, and track admin-released
            refunds.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPolicy((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Info className="h-4 w-4 text-slate-400" />
            {showPolicy ? "Hide Refund Policy" : "Refund Policy"}
          </button>
          <Link
            to="/"
            className="inline-flex rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Browse Events
          </Link>
        </div>
      </div>

      {/* Subtabs: Confirmed | Cancelled | My Refunds */}
      <div
        role="tablist"
        aria-label="Booking sections"
        className="inline-flex flex-wrap gap-1 rounded-2xl border border-slate-200 bg-slate-100/80 p-1"
      >
        {SUBTABS.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => handleTabChange(id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
                isActive
                  ? "bg-slate-900 text-white shadow-xs"
                  : "text-slate-600 hover:bg-white/70 hover:text-slate-900"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {showPolicy && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
          <div className="flex items-center gap-2 font-semibold text-slate-900">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span>EventPulse Cancellation &amp; Refund Policy</span>
          </div>
          <ul className="mt-3 grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
            <li className="rounded-xl bg-emerald-50/70 p-3 text-emerald-900">
              <p className="font-semibold">30-Min Grace Period — 100% Refund</p>
              <p className="mt-0.5 text-emerald-800/80">
                Free cancellation within 30 minutes of booking (if event is 2h+ away).
              </p>
            </li>
            <li className="rounded-xl bg-slate-50 p-3">
              <p className="font-semibold text-slate-900">7+ Days Before — 100% Refund</p>
              <p className="mt-0.5">Full refund with zero cancellation fee.</p>
            </li>
            <li className="rounded-xl bg-slate-50 p-3">
              <p className="font-semibold text-slate-900">48h to 7 Days — 80% Refund</p>
              <p className="mt-0.5">20% cancellation fee applies.</p>
            </li>
            <li className="rounded-xl bg-slate-50 p-3">
              <p className="font-semibold text-slate-900">12h to 48h — 50% Refund</p>
              <p className="mt-0.5">50% cancellation fee applies.</p>
            </li>
            <li className="rounded-xl bg-amber-50/70 p-3 text-amber-950">
              <p className="font-semibold">2h to 12h — Non-Refundable (0%)</p>
              <p className="mt-0.5 text-amber-900/80">
                You may still cancel to release seats, with no refund.
              </p>
            </li>
            <li className="rounded-xl bg-rose-50/70 p-3 text-rose-950">
              <p className="font-semibold">Under 2 Hours — Closed</p>
              <p className="mt-0.5 text-rose-900/80">
                Cancellations lock 2 hours before event start for check-in prep.
              </p>
            </li>
          </ul>
          <p className="mt-3 text-xs text-slate-500">
            Eligible refunds enter <strong>Pending Admin Release</strong> and appear as{" "}
            <strong>Refund Released</strong> with a tracking reference in{" "}
            <strong>My Refunds</strong> once approved by an administrator. If an event
            is cancelled by the organizer, all confirmed attendees automatically
            receive a <strong>100% full refund</strong> with zero cancellation fee.
          </p>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>{feedback}</span>
          </div>
          <div className="flex items-center gap-3">
            {activeTab !== "refunds" && (
              <button
                type="button"
                onClick={() => handleTabChange("refunds")}
                className="text-xs font-semibold text-emerald-800 underline hover:text-emerald-950"
              >
                Open My Refunds
              </button>
            )}
            <button
              type="button"
              onClick={() => setFeedback("")}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-900"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Summary Cards shown inside My Refunds tab */}
      {activeTab === "refunds" && !loading && bookings.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-amber-800">
              Pending Admin Release
            </p>
            <p className="font-mono-num mt-1 text-2xl font-bold text-amber-950">
              {formatCurrency(pendingRefundTotal)}
            </p>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-800">
              Released Refunds
            </p>
            <p className="font-mono-num mt-1 text-2xl font-bold text-emerald-950">
              {formatCurrency(releasedRefundTotal)}
            </p>
          </div>
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {[...Array(3)].map((_, idx) => (
            <div
              key={idx}
              className="h-32 animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
            />
          ))}
        </div>
      ) : bookings.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <ReceiptText className="h-10 w-10 text-slate-400" />
          <h3 className="mt-3 text-base font-semibold text-slate-900">
            {activeTab === "confirmed" && "No confirmed bookings"}
            {activeTab === "cancelled" && "No cancelled bookings"}
            {activeTab === "refunds" && "No refund records yet"}
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            {activeTab === "confirmed" &&
              "Explore upcoming events and reserve your next seat."}
            {activeTab === "cancelled" &&
              "Cancelled bookings will appear here along with their fee breakdown."}
            {activeTab === "refunds" &&
              "When you cancel an eligible booking, your pending and admin-released refunds appear here."}
          </p>
          {activeTab === "confirmed" && (
            <Link
              to="/"
              className="mt-4 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
            >
              Discover Events
            </Link>
          )}
        </div>
      ) : (
        <>
          <div className="space-y-4">
            {bookings.map((booking) => {
              const isConfirmed = booking.status === "confirmed";
              const isEventCancelled = booking.event.status === "cancelled";
              const hasRefundRecord =
                !isConfirmed &&
                booking.refund_amount !== null &&
                booking.refund_amount !== undefined;
              const preview = booking.refund_preview;

              return (
                <article
                  key={booking.id}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center"
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {activeTab !== "refunds" && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${
                            isConfirmed
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-slate-200 bg-slate-100 text-slate-600"
                          }`}
                        >
                          {isConfirmed ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5" />
                          )}
                          {booking.status}
                        </span>
                      )}

                      {isEventCancelled && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
                          <AlertTriangle className="h-3 w-3" />
                          Event Cancelled by Organizer
                        </span>
                      )}

                      {isConfirmed && booking.is_checked_in && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
                          <CheckCircle2 className="h-3 w-3" />
                          Checked In
                        </span>
                      )}

                      {hasRefundRecord && booking.refund_status !== "none" && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                            REFUND_STATUS_STYLES[booking.refund_status] ||
                            REFUND_STATUS_STYLES.not_applicable
                          }`}
                        >
                          {booking.refund_status === "pending" && (
                            <Clock className="h-3 w-3" />
                          )}
                          {booking.refund_status === "processed" && (
                            <CheckCircle2 className="h-3 w-3" />
                          )}
                          {REFUND_STATUS_LABELS[booking.refund_status] ||
                            booking.refund_status}
                        </span>
                      )}

                      {booking.can_cancel && preview?.is_grace_period && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                          <ShieldCheck className="h-3 w-3" />
                          30-min grace period
                        </span>
                      )}

                      <span className="font-mono-num text-xs font-medium text-slate-400">
                        {booking.event.event_code}
                      </span>
                      <span className="text-xs text-slate-400">
                        {booking.cancelled_at
                          ? `Cancelled ${formatEventDate(booking.cancelled_at)}`
                          : `Booked ${formatEventDate(booking.booked_at)}`}
                      </span>
                    </div>

                    <h2 className="text-lg font-bold text-slate-900">
                      {booking.event.name}
                    </h2>

                    <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="h-4 w-4 text-slate-400" />
                        {formatEventDate(booking.event.date_time)}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="h-4 w-4 text-slate-400" />
                        {booking.event.venue}
                      </span>
                      <span className="font-mono-num inline-flex items-center gap-1.5 font-medium text-slate-700">
                        <Ticket className="h-4 w-4 text-slate-400" />
                        {booking.tickets}{" "}
                        {booking.tickets === 1 ? "ticket" : "tickets"}
                      </span>
                    </div>

                    {isEventCancelled && booking.event.cancellation_reason && (
                      <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-3.5 py-2 text-xs text-rose-800">
                        <strong>Organizer notice:</strong>{" "}
                        {booking.event.cancellation_reason}
                      </div>
                    )}

                    {hasRefundRecord && (
                      <div className="mt-2 rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                          <span>
                            {booking.refund_status === "processed"
                              ? "Refunded:"
                              : "Refund amount:"}{" "}
                            <strong className="font-mono-num text-slate-900">
                              {formatCurrency(booking.refund_amount)}
                            </strong>{" "}
                            ({Number(booking.refund_percentage)}%)
                          </span>
                          {Number(booking.cancellation_charge) > 0 && (
                            <span>
                              Cancellation fee:{" "}
                              <strong className="font-mono-num text-rose-700">
                                {formatCurrency(booking.cancellation_charge)}
                              </strong>
                            </span>
                          )}
                          {booking.refund_reference && (
                            <span className="font-mono-num font-medium text-emerald-700">
                              Ref: {booking.refund_reference}
                            </span>
                          )}
                        </div>
                        {booking.refund_reason && (
                          <p className="mt-1 text-[11px] text-slate-500">
                            Applied rule: {booking.refund_reason}
                          </p>
                        )}
                        {booking.refunded_at && (
                          <p className="mt-1 text-[11px] text-emerald-700">
                            Released on {formatEventDate(booking.refunded_at)}
                            {booking.refund_note ? ` — ${booking.refund_note}` : ""}
                          </p>
                        )}
                        {booking.refund_status === "pending" && (
                          <p className="mt-1 text-[11px] text-amber-700">
                            Awaiting administrator review and payout release.
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col gap-3 border-t border-slate-100 pt-3 sm:items-end sm:border-t-0 sm:pt-0">
                    <div className="flex items-center justify-between gap-4 sm:flex-col sm:items-end sm:gap-1">
                      <div className="sm:text-right">
                        <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                          {activeTab === "refunds" ? "Refund amount" : "Total paid"}
                        </p>
                        <p
                          className={`font-mono-num text-lg font-bold ${
                            activeTab === "refunds" &&
                            booking.refund_status === "processed"
                              ? "text-emerald-700"
                              : "text-slate-900"
                          }`}
                        >
                          {activeTab === "refunds"
                            ? formatCurrency(booking.refund_amount)
                            : formatCurrency(booking.total_price)}
                        </p>
                        {activeTab === "refunds" && (
                          <p className="font-mono-num text-[11px] text-slate-400">
                            of {formatCurrency(booking.total_price)} paid
                          </p>
                        )}
                      </div>

                      {booking.can_cancel && preview && (
                        <div className="text-xs text-slate-500 sm:text-right">
                          <p>
                            Est. refund:{" "}
                            <span className="font-mono-num font-semibold text-slate-800">
                              {formatCurrency(preview.refund_amount)}
                            </span>{" "}
                            ({Number(preview.refund_percentage)}%)
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                      {isConfirmed && booking.pass_code && (
                        <button
                          type="button"
                          onClick={() => setTicketBooking(booking)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800"
                        >
                          <QrCode className="h-3.5 w-3.5" />
                          View E-Ticket
                        </button>
                      )}

                      {isConfirmed && (
                        <button
                          type="button"
                          onClick={() => downloadBookingIcs(booking)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                        >
                          <CalendarPlus className="h-3.5 w-3.5" />
                          Add to Calendar
                        </button>
                      )}

                      {booking.can_cancel ? (
                        <button
                          type="button"
                          disabled={cancellingId === booking.id}
                          onClick={() => setSelectedBooking(booking)}
                          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-50"
                        >
                          Cancel Booking
                        </button>
                      ) : (
                        isConfirmed &&
                        booking.cancellation_blocked_reason && (
                          <p className="max-w-[200px] text-xs text-slate-400 sm:text-right">
                            {booking.cancellation_blocked_reason}
                          </p>
                        )
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {(hasPrev || hasNext) && (
            <div className="flex items-center justify-between border-t border-slate-200 pt-4">
              <button
                type="button"
                disabled={!hasPrev}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                Previous
              </button>
              <span className="font-mono-num text-xs font-medium text-slate-500">
                Page {page}
              </span>
              <button
                type="button"
                disabled={!hasNext}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          )}
        </>
      )}

      {/* Cancellation & Refund Breakdown Modal */}
      {selectedBooking && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="cancel-modal-title"
                  className="text-lg font-bold text-slate-900"
                >
                  Cancel Booking?
                </h2>
                <p className="mt-0.5 text-sm text-slate-600">
                  {selectedBooking.event.name} &middot; {selectedBooking.tickets}{" "}
                  {selectedBooking.tickets === 1 ? "ticket" : "tickets"}
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(cancellingId)}
                onClick={() => setSelectedBooking(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {selectedBooking.refund_preview && (
              <div className="mt-5 space-y-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
                  <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-slate-200 pb-2 text-xs">
                    <span className="font-medium text-slate-500">Policy tier</span>
                    <span className="text-right font-semibold text-slate-800">
                      {selectedBooking.refund_preview.policy_label}
                    </span>
                  </div>
                  <div className="space-y-1.5 text-xs">
                    <div className="flex justify-between text-slate-600">
                      <span>Amount paid</span>
                      <span className="font-mono-num font-medium text-slate-900">
                        {formatCurrency(selectedBooking.total_price)}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Cancellation fee</span>
                      <span className="font-mono-num font-medium text-rose-700">
                        &minus;{" "}
                        {formatCurrency(
                          selectedBooking.refund_preview.cancellation_charge
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold text-slate-900">
                      <span>
                        Estimated refund (
                        {Number(selectedBooking.refund_preview.refund_percentage)}%)
                      </span>
                      <span className="font-mono-num text-emerald-700">
                        {formatCurrency(
                          selectedBooking.refund_preview.refund_amount
                        )}
                      </span>
                    </div>
                  </div>
                </div>

                {Number(selectedBooking.refund_preview.refund_amount) > 0 ? (
                  <p className="text-xs text-slate-500">
                    Your seats will be released immediately, and your refund will
                    be queued for administrator approval.
                  </p>
                ) : (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <span>
                      This booking is inside the non-refundable window (2–12 hours
                      before start). Cancelling will release your seats with{" "}
                      <strong>no refund</strong>.
                    </span>
                  </div>
                )}
              </div>
            )}

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={Boolean(cancellingId)}
                onClick={() => setSelectedBooking(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Keep Booking
              </button>
              <button
                type="button"
                disabled={Boolean(cancellingId)}
                onClick={handleConfirmCancel}
                className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {cancellingId ? "Cancelling..." : "Confirm Cancellation"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Digital QR E-Ticket Modal */}
      <ETicketModal
        booking={ticketBooking}
        onClose={() => setTicketBooking(null)}
      />
    </div>
  );
}