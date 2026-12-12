import { useState } from "react";
import { X, Minus, Plus, CheckCircle2, AlertCircle } from "lucide-react";
import { bookEventTickets } from "../api/events";
import { extractApiError } from "../api/client";
import { formatCurrency, formatEventDate } from "../utils/formatters";

export function BookingModal({ event, onClose, onBooked }) {
  const [tickets, setTickets] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [confirmedBooking, setConfirmedBooking] = useState(null);

  if (!event) return null;

  const maxTickets = Math.max(1, event.seats_available);
  const estimatedTotal = Number(event.ticket_price) * tickets;

  const adjustTickets = (delta) => {
    setError("");
    setTickets((prev) => Math.min(maxTickets, Math.max(1, prev + delta)));
  };

  const handleDirectInput = (e) => {
    setError("");
    const parsed = parseInt(e.target.value, 10);
    if (Number.isNaN(parsed)) {
      setTickets(1);
      return;
    }
    setTickets(Math.min(maxTickets, Math.max(1, parsed)));
  };

  const handleConfirmBooking = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const booking = await bookEventTickets(event.id, tickets);
      setConfirmedBooking(booking);
      onBooked(event.id, tickets);
    } catch (err) {
      setError(extractApiError(err, "Unable to complete booking."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[2px]"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="font-mono-num text-xs font-semibold text-emerald-700">
              {event.event_code}
            </p>
            <h2
              id="booking-modal-title"
              className="mt-0.5 text-lg font-bold text-slate-900"
            >
              {confirmedBooking ? "Booking Confirmed" : event.name}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {formatEventDate(event.date_time)} • {event.venue}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {confirmedBooking ? (
          <div className="mt-6">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <div className="flex items-center gap-2 text-emerald-800">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                <p className="text-sm font-semibold">
                  Your seats are locked and confirmed!
                </p>
              </div>
              <dl className="mt-3 space-y-1.5 text-sm text-emerald-900">
                <div className="flex justify-between">
                  <dt className="text-emerald-700">Tickets reserved</dt>
                  <dd className="font-mono-num font-semibold">
                    {confirmedBooking.tickets}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-emerald-700">Total charged</dt>
                  <dd className="font-mono-num font-semibold">
                    {formatCurrency(confirmedBooking.total_price)}
                  </dd>
                </div>
              </dl>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="mt-5 w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleConfirmBooking} className="mt-6 space-y-5">
            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <span>{error}</span>
              </div>
            )}

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex items-center justify-between">
                <div>
                  <label
                    htmlFor="ticket-count"
                    className="block text-sm font-semibold text-slate-900"
                  >
                    Number of tickets
                  </label>
                  <p className="text-xs text-slate-500">
                    {event.seats_available} seat(s) currently available
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Decrease tickets"
                    onClick={() => adjustTickets(-1)}
                    disabled={tickets <= 1}
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <input
                    id="ticket-count"
                    type="number"
                    min={1}
                    max={maxTickets}
                    value={tickets}
                    onChange={handleDirectInput}
                    className="font-mono-num h-9 w-16 rounded-lg border border-slate-200 bg-white text-center text-sm font-semibold text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                  <button
                    type="button"
                    aria-label="Increase tickets"
                    onClick={() => adjustTickets(1)}
                    disabled={tickets >= maxTickets}
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 pt-4">
              <span className="text-sm font-medium text-slate-600">
                Total ({tickets} × {formatCurrency(event.ticket_price)})
              </span>
              <span className="font-mono-num text-xl font-bold text-slate-900">
                {formatCurrency(estimatedTotal)}
              </span>
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
              >
                {submitting ? "Reserving..." : "Confirm Booking"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}