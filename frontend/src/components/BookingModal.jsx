import { useEffect, useRef, useState } from "react";
import {
  X,
  Minus,
  Plus,
  CheckCircle2,
  AlertCircle,
  Tag,
  Clock,
  CreditCard,
  Smartphone,
  Building2,
  ShieldCheck,
} from "lucide-react";
import {
  confirmHoldPayment,
  createCheckoutHold,
  createIdempotencyKey,
  releaseCheckoutHold,
} from "../api/payments";
import { previewEventPromo } from "../api/promos";
import { extractApiError } from "../api/client";
import { formatCurrency, formatEventDate } from "../utils/formatters";

const PAYMENT_METHODS = [
  { id: "upi", label: "UPI", icon: Smartphone },
  { id: "card", label: "Card", icon: CreditCard },
  { id: "netbanking", label: "NetBanking", icon: Building2 },
];

const BANKS = ["HDFC Bank", "ICICI Bank", "State Bank of India", "Axis Bank"];

function formatCountdown(seconds) {
  const safe = Math.max(0, seconds);
  const mins = String(Math.floor(safe / 60)).padStart(2, "0");
  const secs = String(safe % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

export function BookingModal({ event, onClose, onBooked, onSeatsReleased }) {
  const [tickets, setTickets] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  // Promo code state
  const [promoInput, setPromoInput] = useState("");
  const [appliedPromo, setAppliedPromo] = useState(null);
  const [promoLoading, setPromoLoading] = useState(false);
  const [promoError, setPromoError] = useState("");
  const [promoStaleNotice, setPromoStaleNotice] = useState("");

  // 2-phase checkout hold & payment state
  const [holdData, setHoldData] = useState(null); // { booking, payment }
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [releasingHold, setReleasingHold] = useState(false);
  const [confirmedResult, setConfirmedResult] = useState(null); // { booking, payment }

  // Dummy payment gateway form state
  const [paymentMethod, setPaymentMethod] = useState("upi");
  const [upiId, setUpiId] = useState("demo@okaxis");
  const [cardNumber, setCardNumber] = useState("4242 4242 4242 4242");
  const [bankName, setBankName] = useState(BANKS[0]);
  const [simOutcome, setSimOutcome] = useState("success");

  // Stable idempotency keys (rotated only when user starts a new distinct attempt)
  const holdKeyRef = useRef(createIdempotencyKey());
  const payKeyRef = useRef(createIdempotencyKey());

  // Live 10-minute seat-hold countdown
  useEffect(() => {
    if (!holdData?.booking?.hold_expires_at || confirmedResult) return undefined;

    const calcRemaining = () =>
      Math.max(
        0,
        Math.ceil(
          (new Date(holdData.booking.hold_expires_at).getTime() - Date.now()) /
            1000
        )
      );

    setSecondsLeft(calcRemaining());
    const timer = setInterval(() => {
      const remaining = calcRemaining();
      setSecondsLeft(remaining);
      if (remaining <= 0) {
        clearInterval(timer);
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [holdData, confirmedResult]);

  if (!event) return null;

  const maxTickets = Math.max(1, event.seats_available);
  const estimatedSubtotal = Number(event.ticket_price) * tickets;
  const finalTotal = appliedPromo
    ? Number(appliedPromo.total_price)
    : estimatedSubtotal;
  const holdExpired = Boolean(holdData) && secondsLeft <= 0;

  const invalidateAppliedPromo = () => {
    holdKeyRef.current = createIdempotencyKey();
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
      holdKeyRef.current = createIdempotencyKey();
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
    holdKeyRef.current = createIdempotencyKey();
  };

  const handlePromoKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (!appliedPromo && !promoLoading && promoInput.trim()) {
        handleApplyPromo();
      }
    }
  };

  // Stage 1: Create 10-minute seat hold (or instant confirm if ₹0)
  const handleReserveHold = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const result = appliedPromo?.promo_code
        ? await createCheckoutHold(
            event.id,
            tickets,
            appliedPromo.promo_code,
            holdKeyRef.current
          )
        : await createCheckoutHold(event.id, tickets, "", holdKeyRef.current);

      onBooked(event.id, tickets);

      if (result.booking.status === "confirmed") {
        setConfirmedResult(result);
      } else {
        setHoldData(result);
        payKeyRef.current = createIdempotencyKey();
      }
    } catch (err) {
      setError(extractApiError(err, "Unable to reserve seats."));
      holdKeyRef.current = createIdempotencyKey();
    } finally {
      setSubmitting(false);
    }
  };

  // Stage 2: Execute Dummy Payment Gateway
  const handlePayNow = async (e) => {
    e.preventDefault();
    if (!holdData || holdExpired) return;

    setSubmitting(true);
    setError("");
    try {
      const payload = {
        method: paymentMethod,
        outcome: simOutcome,
        upi_id: paymentMethod === "upi" ? upiId : "",
        card_last4:
          paymentMethod === "card"
            ? cardNumber.replace(/\D/g, "").slice(-4) || "4242"
            : "",
        bank_name: paymentMethod === "netbanking" ? bankName : "",
      };

      const result = await confirmHoldPayment(
        holdData.booking.id,
        payload,
        payKeyRef.current
      );
      setConfirmedResult(result);
      setHoldData(null);
    } catch (err) {
      const statusCode = err?.response?.status;
      const serverMsg =
        err?.response?.data?.message ||
        extractApiError(err, "Payment failed. Please try again.");
      setError(serverMsg);
      // Rotate payment idempotency key so user can retry with another method/outcome
      payKeyRef.current = createIdempotencyKey();
      if (statusCode === 400 && /expired/i.test(serverMsg)) {
        onSeatsReleased?.(event.id, holdData.booking.tickets);
        setHoldData(null);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleReleaseHold = async () => {
    if (!holdData) {
      onClose();
      return;
    }
    setReleasingHold(true);
    setError("");
    try {
      await releaseCheckoutHold(holdData.booking.id);
      onSeatsReleased?.(event.id, holdData.booking.tickets);
      setHoldData(null);
      onClose();
    } catch (err) {
      setError(extractApiError(err, "Could not release seat hold."));
    } finally {
      setReleasingHold(false);
    }
  };

  const confirmedBooking = confirmedResult?.booking;
  const confirmedPayment = confirmedResult?.payment;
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
              {confirmedBooking
                ? "Booking Confirmed"
                : holdData
                ? "Complete Payment"
                : event.name}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {formatEventDate(event.date_time)} • {event.venue}
            </p>
          </div>
          <button
            type="button"
            disabled={submitting || releasingHold}
            onClick={holdData ? handleReleaseHold : onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* STAGE 3: CONFIRMED RECEIPT */}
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
                {confirmedPayment?.gateway_payment_id && (
                  <div className="flex justify-between">
                    <dt className="text-emerald-700">Payment ref</dt>
                    <dd className="font-mono-num text-xs font-semibold">
                      {confirmedPayment.gateway_payment_id}
                    </dd>
                  </div>
                )}
                {confirmedPayment?.payment_details && (
                  <div className="flex justify-between">
                    <dt className="text-emerald-700">Method</dt>
                    <dd className="text-xs font-medium">
                      {confirmedPayment.payment_details}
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
        ) : holdData ? (
          /* STAGE 2: DUMMY PAYMENT GATEWAY + 10-MIN SEAT HOLD TIMER */
          <form onSubmit={handlePayNow} className="mt-5 space-y-4">
            <div
              className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                holdExpired
                  ? "border-rose-200 bg-rose-50 text-rose-800"
                  : secondsLeft <= 120
                  ? "border-amber-200 bg-amber-50 text-amber-900"
                  : "border-emerald-200 bg-emerald-50 text-emerald-900"
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-4 w-4 shrink-0" />
                {holdExpired
                  ? "Seat hold expired"
                  : "Seats reserved while you pay"}
              </span>
              <span className="font-mono-num text-sm font-bold">
                {formatCountdown(secondsLeft)}
              </span>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <span>{error}</span>
              </div>
            )}

            {/* Order Summary */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs space-y-1">
              <div className="flex justify-between text-slate-500">
                <span>Order ID</span>
                <span className="font-mono-num font-semibold text-slate-700">
                  {holdData.payment.gateway_order_id}
                </span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>Tickets</span>
                <span className="font-mono-num font-semibold text-slate-800">
                  {holdData.booking.tickets}
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-1.5 text-sm font-bold text-slate-900">
                <span>Amount payable</span>
                <span className="font-mono-num">
                  {formatCurrency(holdData.booking.total_price)}
                </span>
              </div>
            </div>

            {/* Payment Method Selector */}
            <div>
              <p className="mb-1.5 text-xs font-semibold text-slate-700">
                Select payment method
              </p>
              <div className="grid grid-cols-3 gap-2">
                {PAYMENT_METHODS.map(({ id, label, icon: Icon }) => {
                  const active = paymentMethod === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setPaymentMethod(id)}
                      className={`flex flex-col items-center gap-1 rounded-xl border py-2.5 text-xs font-semibold transition-colors ${
                        active
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Method-Specific Dummy Inputs */}
            {paymentMethod === "upi" && (
              <div>
                <label
                  htmlFor="gateway-upi-id"
                  className="block text-xs font-semibold text-slate-700"
                >
                  UPI ID
                </label>
                <input
                  id="gateway-upi-id"
                  type="text"
                  required
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="name@okaxis"
                  className="font-mono-num mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>
            )}

            {paymentMethod === "card" && (
              <div>
                <label
                  htmlFor="gateway-card-number"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Test Card Number (sandbox only — never stored)
                </label>
                <input
                  id="gateway-card-number"
                  type="text"
                  required
                  maxLength={19}
                  value={cardNumber}
                  onChange={(e) => setCardNumber(e.target.value)}
                  placeholder="4242 4242 4242 4242"
                  className="font-mono-num mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>
            )}

            {paymentMethod === "netbanking" && (
              <div>
                <label
                  htmlFor="gateway-bank-select"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Select Bank
                </label>
                <select
                  id="gateway-bank-select"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                >
                  {BANKS.map((bank) => (
                    <option key={bank} value={bank}>
                      {bank}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Sandbox Outcome Simulator */}
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-3">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="gateway-sim-outcome"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                  Sandbox mode
                </label>
                <select
                  id="gateway-sim-outcome"
                  value={simOutcome}
                  onChange={(e) => setSimOutcome(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-slate-900 focus:outline-none"
                >
                  <option value="success">Simulate Success</option>
                  <option value="decline">Simulate Bank Decline</option>
                  <option value="timeout">Simulate Gateway Timeout</option>
                </select>
              </div>
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                disabled={submitting || releasingHold}
                onClick={handleReleaseHold}
                className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {releasingHold ? "Releasing..." : "Cancel Hold"}
              </button>
              <button
                type="submit"
                disabled={submitting || releasingHold || holdExpired}
                className="flex-1 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
              >
                {submitting
                  ? "Processing..."
                  : `Pay ${formatCurrency(holdData.booking.total_price)}`}
              </button>
            </div>
          </form>
        ) : (
          /* STAGE 1: SELECT TICKETS & OPTIONAL PROMO CODE */
          <form onSubmit={handleReserveHold} className="mt-6 space-y-5">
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
              {finalTotal > 0 && (
                <p className="text-[11px] text-slate-400">
                  Seats are held exclusively for 10 minutes during payment.
                </p>
              )}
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
                {submitting
                  ? "Reserving..."
                  : finalTotal === 0
                  ? "Confirm Free Booking"
                  : "Proceed to Payment"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}