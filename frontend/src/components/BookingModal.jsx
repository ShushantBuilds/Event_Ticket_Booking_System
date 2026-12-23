import { useState } from "react";
import {
  X,
  Minus,
  Plus,
  CheckCircle2,
  AlertCircle,
  Tag,
} from "lucide-react";
import { bookEventTickets } from "../api/events";
import { previewEventPromo } from "../api/promos";
import { extractApiError } from "../api/client";
import { formatCurrency, formatEventDate } from "../utils/formatters";

export function BookingModal({ event, onClose, onBooked }) {
  const [tickets, setTickets] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [confirmedBooking, setConfirmedBooking] = useState(null);

  const [promoInput, setPromoInput] = useState("");
  const [appliedPromo, setAppliedPromo] = useState(null);
  const [promoLoading, setPromoLoading] = useState(false);
  const [promoError, setPromoError] = useState("");
  const [promoStaleNotice, setPromoStaleNotice] = useState("");

  if (!event) return null;

  const maxTickets = Math.max(1, event.seats_available);
  const estimatedSubtotal = Number(event.ticket_price) * tickets;
  const finalTotal = appliedPromo
    ? Number(appliedPromo.total_price)
    : estimatedSubtotal;

  const invalidateAppliedPromo = () => {
    if (appliedPromo) {
      setAppliedPromo(null);
      setPromoStaleNotice(
        "Ticket count changed — click Apply to recalculate your promo discount."
      );
    }
  };

  const adjustTickets = (delta) => {
    setError("");
    const next = Math.min(maxTickets, Math.max(1, tickets + delta));
    if (next === tickets) return;
    setTickets(next);
    invalidateAppliedPromo();
  };

  const handleDirectInput = (e) => {
    setError("");
    const parsed = parseInt(e.target.value, 10);
    const next = Number.isNaN(parsed)
      ? 1
      : Math.min(maxTickets, Math.max(1, parsed));
    if (next === tickets) return;
    setTickets(next);
    invalidateAppliedPromo();
  };

  const handleApplyPromo = async () => {
    const code = promoInput.trim().toUpperCase();
    if (!code) {
      setPromoError("Please enter a promo code.");
      return;
    }

    setPromoLoading(true);
    setPromoError("");
    setPromoStaleNotice("");
    setError("");
    try {
      const preview = await previewEventPromo(event.id, tickets, code);
      setAppliedPromo(preview);
      setPromoInput(preview.promo_code);
    } catch (err) {
      setAppliedPromo(null);
      setPromoError(extractApiError(err, "Invalid or ineligible promo code."));
    } finally {
      setPromoLoading(false);
    }
  };

  const handleRemovePromo = () => {
    setAppliedPromo(null);
    setPromoInput("");
    setPromoError("");
    setPromoStaleNotice("");
  };

  const handlePromoKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (!appliedPromo && !promoLoading && promoInput.trim()) {
        handleApplyPromo();
      }
    }
  };

  const handleConfirmBooking = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const booking = appliedPromo?.promo_code
        ? await bookEventTickets(event.id, tickets, appliedPromo.promo_code)
        : await bookEventTickets(event.id, tickets);
      setConfirmedBooking(booking);
      onBooked(event.id, tickets);
    } catch (err) {
      setError(extractApiError(err, "Unable to complete booking."));
    } finally {
      setSubmitting(false);
    }
  };

  const hasConfirmedDiscount =
    confirmedBooking &&
    (Number(confirmedBooking.discount_amount) > 0 ||
      Boolean(confirmedBooking.promo_code_snapshot));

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
                {confirmedBooking.pass_code && (
                  <div className="flex justify-between">
                    <dt className="text-emerald-700">Gate pass code</dt>
                    <dd className="font-mono-num font-semibold">
                      {confirmedBooking.pass_code}
                    </dd>
                  </div>
                )}
                {hasConfirmedDiscount && (
                  <>
                    <div className="flex justify-between">
                      <dt className="text-emerald-700">Subtotal</dt>
                      <dd className="font-mono-num font-medium">
                        {formatCurrency(confirmedBooking.subtotal_price)}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-emerald-700">
                        Promo ({confirmedBooking.promo_code_snapshot})
                      </dt>
                      <dd className="font-mono-num font-semibold">
                        &minus; {formatCurrency(confirmedBooking.discount_amount)}
                      </dd>
                    </div>
                  </>
                )}
                <div className="flex justify-between border-t border-emerald-200/70 pt-1.5">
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
                    disabled={submitting || tickets <= 1}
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
                    disabled={submitting}
                    onChange={handleDirectInput}
                    className="font-mono-num h-9 w-16 rounded-lg border border-slate-200 bg-white text-center text-sm font-semibold text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                  <button
                    type="button"
                    aria-label="Increase tickets"
                    onClick={() => adjustTickets(1)}
                    disabled={submitting || tickets >= maxTickets}
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Optional Promo Code Input */}
            <div>
              <label
                htmlFor="booking-promo-input"
                className="block text-xs font-semibold text-slate-700"
              >
                Promo code (optional)
              </label>
              <div className="mt-1.5 flex gap-2">
                <div className="relative flex-1">
                  <Tag className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    id="booking-promo-input"
                    type="text"
                    maxLength={40}
                    value={promoInput}
                    disabled={submitting || promoLoading || Boolean(appliedPromo)}
                    onChange={(e) => {
                      setPromoInput(e.target.value.toUpperCase());
                      if (promoError) setPromoError("");
                    }}
                    onKeyDown={handlePromoKeyDown}
                    placeholder="e.g. EARLY20"
                    className="font-mono-num w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs uppercase text-slate-900 focus:border-slate-900 focus:outline-none disabled:bg-slate-50"
                  />
                </div>

                {appliedPromo ? (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleRemovePromo}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Remove
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={submitting || promoLoading || !promoInput.trim()}
                    onClick={handleApplyPromo}
                    className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
                  >
                    {promoLoading ? "Checking..." : "Apply"}
                  </button>
                )}
              </div>

              {appliedPromo && (
                <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Applied — saving {formatCurrency(appliedPromo.discount_amount)}
                    {appliedPromo.description
                      ? ` (${appliedPromo.description})`
                      : ""}
                  </span>
                </p>
              )}

              {promoStaleNotice && !appliedPromo && (
                <p className="mt-1.5 text-xs text-amber-700">
                  {promoStaleNotice}
                </p>
              )}

              {promoError && (
                <p role="alert" className="mt-1.5 text-xs text-rose-600">
                  {promoError}
                </p>
              )}
            </div>

            {/* Price Breakdown */}
            <div className="space-y-1.5 border-t border-slate-100 pt-4">
              {appliedPromo && (
                <>
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>
                      Subtotal ({tickets} × {formatCurrency(event.ticket_price)})
                    </span>
                    <span className="font-mono-num font-medium text-slate-700">
                      {formatCurrency(appliedPromo.subtotal_price)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-emerald-700">
                    <span>Promo ({appliedPromo.promo_code})</span>
                    <span className="font-mono-num font-semibold">
                      &minus; {formatCurrency(appliedPromo.discount_amount)}
                    </span>
                  </div>
                </>
              )}
              <div className="flex items-center justify-between pt-1">
                <span className="text-sm font-medium text-slate-600">
                  {appliedPromo
                    ? "Total after discount"
                    : `Total (${tickets} × ${formatCurrency(event.ticket_price)})`}
                </span>
                <span className="font-mono-num text-xl font-bold text-slate-900">
                  {formatCurrency(finalTotal)}
                </span>
              </div>
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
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