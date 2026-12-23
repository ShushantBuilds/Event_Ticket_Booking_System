import { useState } from "react";
import { AlertTriangle, X } from "lucide-react";
import { formatEventDate } from "../utils/formatters";

export function CancelEventModal({ event, submitting, onConfirm, onClose }) {
  const [reason, setReason] = useState("");
  const [autoReleaseRefunds, setAutoReleaseRefunds] = useState(false);

  if (!event) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!reason.trim()) return;
    onConfirm({ reason: reason.trim(), autoReleaseRefunds });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-event-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
              <AlertTriangle className="h-5 w-5" />
            </span>
            <div>
              <h2
                id="cancel-event-modal-title"
                className="text-lg font-bold text-slate-900"
              >
                Cancel Event &amp; Refund Attendees
              </h2>
              <p className="mt-0.5 text-sm text-slate-600">
                {event.name} &middot; {formatEventDate(event.date_time)}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
          This permanently cancels the event, closes ticket sales, and triggers a{" "}
          <strong>100% full refund (₹0 fee)</strong> for every confirmed booking.
        </div>

        <div className="mt-4">
          <label
            htmlFor="event-cancel-reason"
            className="block text-xs font-semibold text-slate-700"
          >
            Cancellation reason (shown to affected attendees)
          </label>
          <textarea
            id="event-cancel-reason"
            required
            rows={3}
            maxLength={255}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Severe weather warning at the outdoor venue"
            className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-slate-400 focus:outline-none"
          />
        </div>

        <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={autoReleaseRefunds}
            onChange={(e) => setAutoReleaseRefunds(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
          />
          <span>
            <strong className="block text-slate-900">
              Auto-release all refunds immediately
            </strong>
            Skip the Pending Admin Release queue and mark all attendee refunds as
            Released right away with RFND references.
          </span>
        </label>

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Keep Event Active
          </button>
          <button
            type="submit"
            disabled={submitting || !reason.trim()}
            className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
          >
            {submitting ? "Cancelling..." : "Cancel Event"}
          </button>
        </div>
      </form>
    </div>
  );
}