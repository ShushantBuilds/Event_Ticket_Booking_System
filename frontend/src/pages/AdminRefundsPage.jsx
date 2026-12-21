import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ReceiptText,
  Send,
  User,
  Calendar,
  X,
} from "lucide-react";
import {
  fetchAdminCancellations,
  releaseBookingRefund,
} from "../api/bookings";
import { extractApiError } from "../api/client";
import { formatCurrency, formatEventDate } from "../utils/formatters";

const STATUS_FILTERS = [
  { id: "", label: "All Cancellations" },
  { id: "pending", label: "Pending Release" },
  { id: "processed", label: "Released" },
  { id: "not_applicable", label: "Non-Refundable" },
];

const BADGE_STYLES = {
  pending: "border-amber-200 bg-amber-50 text-amber-800",
  processed: "border-emerald-200 bg-emerald-50 text-emerald-700",
  failed: "border-rose-200 bg-rose-50 text-rose-700",
  not_applicable: "border-slate-200 bg-slate-100 text-slate-600",
};

const BADGE_LABELS = {
  pending: "Pending Release",
  processed: "Refund Released",
  failed: "Failed",
  not_applicable: "No Refund",
};

export function AdminRefundsPage() {
  const [items, setItems] = useState([]);
  const [statusFilter, setStatusFilter] = useState("pending");
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [hasPrev, setHasPrev] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [selectedRefund, setSelectedRefund] = useState(null);
  const [refundNote, setRefundNote] = useState("");
  const [releasingId, setReleasingId] = useState(null);

  const loadCancellations = useCallback(async (targetPage, targetStatus) => {
    setLoading(true);
    setError("");
    try {
      const data = await fetchAdminCancellations(targetPage, targetStatus);
      setItems(data.results || []);
      setHasNext(Boolean(data.next));
      setHasPrev(Boolean(data.previous));
    } catch (err) {
      setError(extractApiError(err, "Failed to load cancellations."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCancellations(page, statusFilter);
  }, [page, statusFilter, loadCancellations]);

  const handleFilterChange = (nextStatus) => {
    setStatusFilter(nextStatus);
    setPage(1);
    setError("");
  };

  const handleRelease = async (e) => {
    e.preventDefault();
    if (!selectedRefund) return;

    const target = selectedRefund;
    setReleasingId(target.id);
    setError("");
    setFeedback("");
    try {
      const updated = await releaseBookingRefund(target.id, refundNote);
      setItems((prev) =>
        statusFilter === "pending"
          ? prev.filter((item) => item.id !== target.id)
          : prev.map((item) => (item.id === target.id ? updated : item))
      );
      setSelectedRefund(null);
      setRefundNote("");
      setFeedback(
        `Released ${formatCurrency(updated.refund_amount)} refund to ${
          updated.customer?.full_name || "customer"
        } (Ref: ${updated.refund_reference}).`
      );
    } catch (err) {
      setError(extractApiError(err, "Could not release refund."));
    } finally {
      setReleasingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Cancellations &amp; Refund Releases
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Review cancelled bookings and release approved refunds. Released refunds
          immediately appear in the customer&apos;s My Refunds tab.
        </p>
      </div>

      {/* Filter Pills */}
      <div className="inline-flex flex-wrap gap-1 rounded-2xl border border-slate-200 bg-slate-100/80 p-1">
        {STATUS_FILTERS.map((f) => {
          const active = statusFilter === f.id;
          return (
            <button
              key={f.id || "all"}
              type="button"
              onClick={() => handleFilterChange(f.id)}
              className={`rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
                active
                  ? "bg-slate-900 text-white shadow-xs"
                  : "text-slate-600 hover:bg-white/70 hover:text-slate-900"
              }`}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {feedback && (
        <div
          role="status"
          className="flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>{feedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback("")}
            className="text-xs font-semibold text-emerald-700 hover:text-emerald-900"
          >
            Dismiss
          </button>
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

      {loading ? (
        <div className="space-y-3">
          {[...Array(3)].map((_, idx) => (
            <div
              key={idx}
              className="h-32 animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <ReceiptText className="h-10 w-10 text-slate-400" />
          <h3 className="mt-3 text-base font-semibold text-slate-900">
            No matching cancellations
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            {statusFilter === "pending"
              ? "All pending refunds have been processed."
              : "No cancelled bookings match this filter."}
          </p>
        </div>
      ) : (
        <>
          <div className="space-y-4">
            {items.map((booking) => {
              const isPending = booking.refund_status === "pending";
              return (
                <article
                  key={booking.id}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center"
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                          BADGE_STYLES[booking.refund_status] ||
                          BADGE_STYLES.not_applicable
                        }`}
                      >
                        {isPending ? (
                          <Clock className="h-3 w-3" />
                        ) : (
                          <CheckCircle2 className="h-3 w-3" />
                        )}
                        {BADGE_LABELS[booking.refund_status] ||
                          booking.refund_status}
                      </span>
                      <span className="font-mono-num text-xs text-slate-400">
                        {booking.event.event_code}
                      </span>
                      {booking.cancelled_at && (
                        <span className="text-xs text-slate-400">
                          Cancelled {formatEventDate(booking.cancelled_at)}
                        </span>
                      )}
                    </div>

                    <h2 className="text-lg font-bold text-slate-900">
                      {booking.event.name}
                    </h2>

                    <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-600">
                      {booking.customer && (
                        <span className="inline-flex items-center gap-1.5">
                          <User className="h-4 w-4 text-slate-400" />
                          {booking.customer.full_name} ({booking.customer.email})
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="h-4 w-4 text-slate-400" />
                        {formatEventDate(booking.event.date_time)}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span>
                        Paid:{" "}
                        <strong className="font-mono-num text-slate-800">
                          {formatCurrency(booking.total_price)}
                        </strong>{" "}
                        ({booking.tickets}x)
                      </span>
                      <span>
                        Fee:{" "}
                        <strong className="font-mono-num text-rose-700">
                          {formatCurrency(booking.cancellation_charge)}
                        </strong>
                      </span>
                      {booking.refund_reason && (
                        <span>Rule: {booking.refund_reason}</span>
                      )}
                    </div>

                    {booking.refund_reference && (
                      <p className="text-xs text-emerald-700">
                        <span className="font-mono-num font-semibold">
                          Ref: {booking.refund_reference}
                        </span>
                        {booking.refunded_by_name
                          ? ` • Released by ${booking.refunded_by_name}`
                          : ""}
                        {booking.refund_note ? ` — "${booking.refund_note}"` : ""}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-3 sm:flex-col sm:items-end sm:border-t-0 sm:pt-0">
                    <div className="sm:text-right">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                        Refund ({Number(booking.refund_percentage)}%)
                      </p>
                      <p className="font-mono-num text-lg font-bold text-slate-900">
                        {formatCurrency(booking.refund_amount)}
                      </p>
                    </div>

                    {isPending && (
                      <button
                        type="button"
                        disabled={releasingId === booking.id}
                        onClick={() => {
                          setSelectedRefund(booking);
                          setRefundNote("");
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        Release Refund
                      </button>
                    )}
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

      {/* Release Refund Confirmation Modal */}
      {selectedRefund && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="release-refund-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
        >
          <form
            onSubmit={handleRelease}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="release-refund-title"
                  className="text-lg font-bold text-slate-900"
                >
                  Release Refund?
                </h2>
                <p className="mt-0.5 text-sm text-slate-600">
                  {selectedRefund.customer?.full_name} &middot;{" "}
                  {selectedRefund.event.name}
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(releasingId)}
                onClick={() => setSelectedRefund(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs space-y-1.5">
              <div className="flex justify-between text-slate-600">
                <span>Original amount</span>
                <span className="font-mono-num font-medium text-slate-900">
                  {formatCurrency(selectedRefund.total_price)}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Cancellation fee</span>
                <span className="font-mono-num font-medium text-rose-700">
                  &minus; {formatCurrency(selectedRefund.cancellation_charge)}
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold text-slate-900">
                <span>Refund payout ({Number(selectedRefund.refund_percentage)}%)</span>
                <span className="font-mono-num text-emerald-700">
                  {formatCurrency(selectedRefund.refund_amount)}
                </span>
              </div>
            </div>

            <div className="mt-4">
              <label
                htmlFor="refund-note"
                className="block text-xs font-semibold text-slate-700"
              >
                Admin note (optional)
              </label>
              <input
                id="refund-note"
                type="text"
                maxLength={255}
                value={refundNote}
                onChange={(e) => setRefundNote(e.target.value)}
                placeholder="e.g. Approved & credited to original payment source"
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-slate-400 focus:outline-none"
              />
            </div>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={Boolean(releasingId)}
                onClick={() => setSelectedRefund(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={Boolean(releasingId)}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {releasingId ? "Releasing..." : "Confirm Release"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}