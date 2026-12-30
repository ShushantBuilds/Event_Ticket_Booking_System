import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Lock,
  ShieldCheck,
  Tag,
  Ticket,
  ArrowLeft,
} from "lucide-react";
import {
  createCheckoutOrder,
  fetchCheckoutOrder,
  previewCartPromo,
  releaseCheckoutOrder,
  verifyRazorpayPayment,
} from "../api/cart";
import { createIdempotencyKey } from "../api/payments";
import { extractApiError } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import { loadRazorpayCheckout } from "../utils/razorpay";
import { formatCurrency, formatEventDate } from "../utils/formatters";

function formatCountdown(seconds) {
  const safe = Math.max(0, seconds);
  const mins = String(Math.floor(safe / 60)).padStart(2, "0");
  const secs = String(safe % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

export function CheckoutPage() {
  const { user } = useAuth();
  const { cart, refreshCart } = useCart();

  // Attendee billing contact (prefilled into Razorpay popup)
  const [contactPhone, setContactPhone] = useState("");

  // Promo state
  const [promoInput, setPromoInput] = useState("");
  const [appliedPromo, setAppliedPromo] = useState(null);
  const [promoLoading, setPromoLoading] = useState(false);
  const [promoError, setPromoError] = useState("");

  // Active order & Razorpay state
  const [activeOrder, setActiveOrder] = useState(null); // { order, razorpay }
  const [confirmedOrder, setConfirmedOrder] = useState(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [error, setError] = useState("");

  const orderKeyRef = useRef(createIdempotencyKey());

  // 10-minute seat hold countdown timer
  useEffect(() => {
    if (!activeOrder?.order?.hold_expires_at || confirmedOrder) return undefined;

    const calcRemaining = () =>
      Math.max(
        0,
        Math.ceil(
          (new Date(activeOrder.order.hold_expires_at).getTime() - Date.now()) /
            1000
        )
      );

    setSecondsLeft(calcRemaining());
    const timer = setInterval(() => {
      const rem = calcRemaining();
      setSecondsLeft(rem);
      if (rem <= 0) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [activeOrder, confirmedOrder]);

  // Lightweight webhook sync fallback: if Razorpay webhook confirms the order
  // while the user is on this screen, pick it up automatically.
  useEffect(() => {
    if (!activeOrder?.order?.id || confirmedOrder || secondsLeft <= 0) {
      return undefined;
    }
    const poll = setInterval(async () => {
      try {
        const latest = await fetchCheckoutOrder(activeOrder.order.id);
        if (latest.status === "paid") {
          setConfirmedOrder(latest);
          setActiveOrder(null);
          refreshCart();
        }
      } catch {
        // Ignore transient polling failures
      }
    }, 5000);
    return () => clearInterval(poll);
  }, [activeOrder, confirmedOrder, secondsLeft, refreshCart]);

  const subtotal = Number(cart.subtotal_price || 0);
  const discount = appliedPromo ? Number(appliedPromo.discount_amount) : 0;
  const grandTotal = appliedPromo ? Number(appliedPromo.total_price) : subtotal;
  const holdExpired = Boolean(activeOrder) && secondsLeft <= 0;

  const handleApplyPromo = async (e) => {
    e.preventDefault();
    const code = promoInput.trim().toUpperCase();
    if (!code) return;
    setPromoLoading(true);
    setPromoError("");
    try {
      const preview = await previewCartPromo(code);
      setAppliedPromo(preview);
      setPromoInput(preview.promo_code);
      orderKeyRef.current = createIdempotencyKey();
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
    orderKeyRef.current = createIdempotencyKey();
  };

  const openRazorpayModal = async (orderPayload) => {
    const loaded = await loadRazorpayCheckout();
    if (!loaded || !window.Razorpay) {
      setError(
        "Could not load Razorpay Checkout script. Check your internet connection and retry."
      );
      return;
    }

    const { order, razorpay } = orderPayload;

    const rzp = new window.Razorpay({
      key: razorpay.key_id,
      amount: razorpay.amount,
      currency: razorpay.currency,
      name: razorpay.name,
      description: razorpay.description,
      order_id: razorpay.order_id,
      prefill: {
        name: razorpay.prefill?.name || user?.full_name || "",
        email: razorpay.prefill?.email || user?.email || "",
        contact: contactPhone.trim() || undefined,
      },
      theme: { color: "#059669" },
      modal: {
        ondismiss: () => {
          setError(
            "Payment window closed. Your seats remain held until the timer expires — click Resume Payment to try again."
          );
        },
      },
      handler: async (response) => {
        setVerifying(true);
        setError("");
        try {
          const verified = await verifyRazorpayPayment(order.id, response);
          setConfirmedOrder(verified);
          setActiveOrder(null);
          await refreshCart();
        } catch (err) {
          setError(
            extractApiError(
              err,
              "Payment verification failed. If money was debited, our webhook will reconcile your tickets automatically."
            )
          );
        } finally {
          setVerifying(false);
        }
      },
    });

    rzp.on("payment.failed", (resp) => {
      const reason =
        resp?.error?.description || "Payment was declined. Please retry.";
      setError(`${reason} Your seats are still held for the remaining time.`);
    });

    rzp.open();
  };

  const handlePlaceOrderAndPay = async () => {
    setSubmitting(true);
    setError("");
    try {
      const result = await createCheckoutOrder(
        appliedPromo?.promo_code || "",
        orderKeyRef.current
      );

      if (result.order.status === "paid" || !result.razorpay) {
        setConfirmedOrder(result.order);
        await refreshCart();
        return;
      }

      setActiveOrder(result);
      await openRazorpayModal(result);
    } catch (err) {
      setError(extractApiError(err, "Unable to initiate checkout."));
      orderKeyRef.current = createIdempotencyKey();
    } finally {
      setSubmitting(false);
    }
  };

  const handleReleaseHold = async () => {
    if (!activeOrder?.order?.id) return;
    setReleasing(true);
    setError("");
    try {
      await releaseCheckoutOrder(activeOrder.order.id);
      setActiveOrder(null);
      orderKeyRef.current = createIdempotencyKey();
      await refreshCart();
    } catch (err) {
      setError(extractApiError(err, "Could not release seat hold."));
    } finally {
      setReleasing(false);
    }
  };

  // Confirmed Receipt View
  if (confirmedOrder) {
    return (
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="rounded-2xl border border-emerald-200 bg-white p-6 shadow-xs">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="h-6 w-6" />
            </span>
            <div>
              <h1 className="text-xl font-bold text-slate-900">
                Payment Successful — Tickets Confirmed!
              </h1>
              <p className="text-xs text-slate-500">
                Receipt{" "}
                <span className="font-mono-num font-semibold text-slate-700">
                  {confirmedOrder.receipt}
                </span>
                {confirmedOrder.razorpay_payment_id && (
                  <>
                    {" "}
                    &middot; Razorpay Ref{" "}
                    <span className="font-mono-num font-semibold text-slate-700">
                      {confirmedOrder.razorpay_payment_id}
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="mt-6 space-y-3">
            {confirmedOrder.bookings?.map((bk) => (
              <div
                key={bk.id}
                className="flex flex-col justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center"
              >
                <div>
                  <p className="font-semibold text-slate-900">
                    {bk.event.name}
                  </p>
                  <p className="text-xs text-slate-500">
                    {formatEventDate(bk.event.date_time)} &middot;{" "}
                    {bk.event.venue}
                  </p>
                  <p className="mt-1 text-xs font-medium text-emerald-700">
                    Gate Pass:{" "}
                    <span className="font-mono-num font-bold">
                      {bk.pass_code}
                    </span>
                  </p>
                </div>
                <div className="text-sm sm:text-right">
                  <p className="font-mono-num font-bold text-slate-900">
                    {formatCurrency(bk.total_price)}
                  </p>
                  <p className="text-xs text-slate-500">
                    {bk.tickets} {bk.tickets === 1 ? "ticket" : "tickets"}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-5 flex items-center justify-between border-t border-slate-200 pt-4 text-sm font-bold text-slate-900">
            <span>Total Paid</span>
            <span className="font-mono-num text-lg text-emerald-700">
              {formatCurrency(confirmedOrder.total_price)}
            </span>
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              to="/bookings"
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
            >
              <Ticket className="h-4 w-4" />
              View My E-Tickets
            </Link>
            <Link
              to="/"
              className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Browse More Events
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Empty cart guard (when no active hold is open)
  if (!activeOrder && cart.items.length === 0) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
        <h1 className="text-lg font-bold text-slate-900">
          Nothing to check out
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Add tickets to your cart before proceeding to checkout.
        </p>
        <Link
          to="/"
          className="mt-5 inline-flex rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
        >
          Browse Events
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <Link
            to="/cart"
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Cart
          </Link>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Checkout
          </h1>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
          <Lock className="h-3.5 w-3.5" />
          Secured by Razorpay
        </span>
      </div>

      {/* Live 10-Minute Hold Banner (active once order is created) */}
      {activeOrder && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm font-semibold ${
            holdExpired
              ? "border-rose-200 bg-rose-50 text-rose-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-900"
          }`}
        >
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 shrink-0" />
            <span>
              {holdExpired
                ? "Your 10-minute seat reservation has expired. Release and start a new checkout."
                : `Seats reserved for Order ${activeOrder.order.receipt}. Complete payment before the timer runs out.`}
            </span>
          </div>
          <span className="font-mono-num text-base font-bold">
            {formatCountdown(secondsLeft)}
          </span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left Column: Attendee Info, Items & Promo */}
        <div className="space-y-5 lg:col-span-7">
          {/* Attendee Contact */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="text-base font-bold text-slate-900">
              1. Attendee Details
            </h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-500">
                  Full Name
                </label>
                <input
                  type="text"
                  disabled
                  value={user?.full_name || ""}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500">
                  Email (E-Ticket delivery)
                </label>
                <input
                  type="email"
                  disabled
                  value={user?.email || ""}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700"
                />
              </div>
              <div className="sm:col-span-2">
                <label
                  htmlFor="checkout-phone"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Mobile Number (optional — prefilled in Razorpay UPI/OTP)
                </label>
                <input
                  id="checkout-phone"
                  type="tel"
                  disabled={Boolean(activeOrder)}
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="font-mono-num mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none disabled:bg-slate-50"
                />
              </div>
            </div>
          </section>

          {/* Ticket Breakdown */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="text-base font-bold text-slate-900">
              2. Tickets in This Order
            </h2>
            <div className="mt-3 divide-y divide-slate-100">
              {cart.items.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-4 py-3 text-sm"
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {item.event.name}
                    </p>
                    <p className="text-xs text-slate-500">
                      {formatEventDate(item.event.date_time)} &middot;{" "}
                      {item.tickets} × {formatCurrency(item.event.ticket_price)}
                    </p>
                  </div>
                  <span className="font-mono-num font-semibold text-slate-900">
                    {formatCurrency(item.line_total)}
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* Promo Code */}
          {!activeOrder && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="text-base font-bold text-slate-900">
                3. Promo Code
              </h2>
              <form onSubmit={handleApplyPromo} className="mt-3 flex gap-2">
                <div className="relative flex-1">
                  <Tag className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    maxLength={40}
                    value={promoInput}
                    disabled={promoLoading || Boolean(appliedPromo)}
                    onChange={(e) => {
                      setPromoInput(e.target.value.toUpperCase());
                      if (promoError) setPromoError("");
                    }}
                    placeholder="Enter promo code (e.g. EARLY20)"
                    className="font-mono-num w-full rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-sm uppercase focus:border-slate-900 focus:outline-none disabled:bg-slate-50"
                  />
                </div>
                {appliedPromo ? (
                  <button
                    type="button"
                    onClick={handleRemovePromo}
                    className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Remove
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={promoLoading || !promoInput.trim()}
                    className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
                  >
                    {promoLoading ? "Checking..." : "Apply"}
                  </button>
                )}
              </form>
              {appliedPromo && (
                <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" />
                  Code {appliedPromo.promo_code} applied — saving{" "}
                  {formatCurrency(appliedPromo.discount_amount)}!
                </p>
              )}
              {promoError && (
                <p role="alert" className="mt-2 text-xs text-rose-600">
                  {promoError}
                </p>
              )}
            </section>
          )}
        </div>

        {/* Right Column: Payment Summary & Razorpay Launch */}
        <aside className="lg:col-span-5">
          <div className="sticky top-24 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
            <h2 className="text-base font-bold text-slate-900">
              Payment Summary
            </h2>

            <dl className="space-y-2 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal ({cart.total_tickets} tickets)</span>
                <dd className="font-mono-num font-medium text-slate-900">
                  {formatCurrency(
                    activeOrder ? activeOrder.order.subtotal_price : subtotal
                  )}
                </dd>
              </div>
              {(discount > 0 || Number(activeOrder?.order?.discount_amount) > 0) && (
                <div className="flex justify-between text-emerald-700">
                  <span>
                    Promo (
                    {activeOrder?.order?.promo_code_snapshot ||
                      appliedPromo?.promo_code}
                    )
                  </span>
                  <dd className="font-mono-num font-semibold">
                    &minus;{" "}
                    {formatCurrency(
                      activeOrder ? activeOrder.order.discount_amount : discount
                    )}
                  </dd>
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <span>Platform fee</span>
                <dd className="font-mono-num font-medium text-emerald-700">
                  FREE
                </dd>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-3 text-base font-bold text-slate-900">
                <span>Total Payable</span>
                <dd className="font-mono-num text-lg">
                  {formatCurrency(
                    activeOrder ? activeOrder.order.total_price : grandTotal
                  )}
                </dd>
              </div>
            </dl>

            {activeOrder ? (
              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={verifying || holdExpired}
                  onClick={() => openRazorpayModal(activeOrder)}
                  className="w-full rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {verifying
                    ? "Verifying Payment..."
                    : `Resume Razorpay Payment (${formatCurrency(
                        activeOrder.order.total_price
                      )})`}
                </button>
                <button
                  type="button"
                  disabled={releasing || verifying}
                  onClick={handleReleaseHold}
                  className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  {releasing ? "Releasing Seats..." : "Cancel & Release Seats"}
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={submitting || verifying || cart.has_unavailable_items}
                onClick={handlePlaceOrderAndPay}
                className="w-full rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50"
              >
                {submitting
                  ? "Preparing Razorpay Checkout..."
                  : grandTotal === 0
                  ? "Confirm Free Tickets"
                  : `Pay ${formatCurrency(grandTotal)} with Razorpay`}
              </button>
            )}

            <div className="flex items-start gap-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <span>
                Supports UPI, Credit/Debit Cards, NetBanking, and Wallets via
                Razorpay. Seats lock for 10 minutes while you complete payment.
              </span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}