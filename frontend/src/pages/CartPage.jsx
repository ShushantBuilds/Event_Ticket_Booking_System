import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ShoppingBag,
  Trash2,
  Minus,
  Plus,
  Calendar,
  MapPin,
  AlertCircle,
  ArrowRight,
} from "lucide-react";
import { useCart } from "../context/CartContext";
import { extractApiError } from "../api/client";
import { formatCurrency, formatEventDate } from "../utils/formatters";

export function CartPage() {
  const navigate = useNavigate();
  const { cart, loading, setItemQuantity, removeItem, clearCart } = useCart();
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState("");

  const handleQtyChange = async (item, nextQty) => {
    setBusyId(item.id);
    setError("");
    try {
      await setItemQuantity(item.id, nextQty);
    } catch (err) {
      setError(extractApiError(err, "Could not update ticket quantity."));
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (itemId) => {
    setBusyId(itemId);
    setError("");
    try {
      await removeItem(itemId);
    } catch (err) {
      setError(extractApiError(err, "Could not remove item from cart."));
    } finally {
      setBusyId(null);
    }
  };

  const handleClear = async () => {
    setBusyId("clear");
    setError("");
    try {
      await clearCart();
    } catch (err) {
      setError(extractApiError(err, "Could not clear cart."));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Your Ticket Cart
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Review selected events and quantities before locking your seats for
            payment.
          </p>
        </div>
        {cart.items.length > 0 && (
          <button
            type="button"
            disabled={busyId === "clear"}
            onClick={handleClear}
            className="self-start rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 sm:self-auto"
          >
            Clear Cart
          </button>
        )}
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

      {loading && cart.items.length === 0 ? (
        <div className="space-y-3">
          {[...Array(2)].map((_, i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-white"
            />
          ))}
        </div>
      ) : cart.items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <ShoppingBag className="h-10 w-10 text-slate-400" />
          <h2 className="mt-3 text-base font-semibold text-slate-900">
            Your cart is empty
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Browse upcoming events and add tickets to build your order.
          </p>
          <Link
            to="/"
            className="mt-5 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Browse Events
          </Link>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Cart Line Items */}
          <div className="space-y-4 lg:col-span-8">
            {cart.items.map((item) => {
              const ev = item.event;
              const isBusy = busyId === item.id;
              return (
                <article
                  key={item.id}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono-num text-xs font-semibold text-emerald-700">
                        {ev.event_code}
                      </span>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium capitalize text-slate-600">
                        {ev.category}
                      </span>
                    </div>
                    <h2 className="text-lg font-bold text-slate-900">
                      {ev.name}
                    </h2>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5" />
                        {formatEventDate(ev.date_time)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" />
                        {ev.venue}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">
                      {formatCurrency(ev.ticket_price)} per ticket &middot;{" "}
                      {ev.seats_available} seat(s) available
                    </p>
                    {item.issue && (
                      <p className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700">
                        <AlertCircle className="h-3.5 w-3.5" />
                        {item.issue}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-3 sm:flex-col sm:items-end sm:border-t-0 sm:pt-0">
                    <p className="font-mono-num text-lg font-bold text-slate-900">
                      {formatCurrency(item.line_total)}
                    </p>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        aria-label={`Decrease quantity for ${ev.name}`}
                        onClick={() => handleQtyChange(item, item.tickets - 1)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="font-mono-num w-8 text-center text-sm font-bold text-slate-900">
                        {item.tickets}
                      </span>
                      <button
                        type="button"
                        disabled={isBusy || item.tickets >= ev.seats_available}
                        aria-label={`Increase quantity for ${ev.name}`}
                        onClick={() => handleQtyChange(item, item.tickets + 1)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        aria-label={`Remove ${ev.name}`}
                        onClick={() => handleRemove(item.id)}
                        className="ml-1 rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Sticky Order Summary */}
          <aside className="lg:col-span-4">
            <div className="sticky top-24 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
              <h2 className="text-base font-bold text-slate-900">
                Order Summary
              </h2>

              <dl className="space-y-2 text-sm">
                <div className="flex justify-between text-slate-600">
                  <span>Events</span>
                  <dd className="font-mono-num font-semibold text-slate-900">
                    {cart.item_count}
                  </dd>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Total tickets</span>
                  <dd className="font-mono-num font-semibold text-slate-900">
                    {cart.total_tickets}
                  </dd>
                </div>
                <div className="flex justify-between border-t border-slate-100 pt-2.5 text-base font-bold text-slate-900">
                  <span>Subtotal</span>
                  <dd className="font-mono-num">
                    {formatCurrency(cart.subtotal_price)}
                  </dd>
                </div>
              </dl>

              {cart.has_unavailable_items && (
                <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  Resolve the highlighted availability issues above before
                  checking out.
                </p>
              )}

              <button
                type="button"
                disabled={cart.has_unavailable_items}
                onClick={() => navigate("/checkout")}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50"
              >
                <span>Proceed to Checkout</span>
                <ArrowRight className="h-4 w-4" />
              </button>

              <Link
                to="/"
                className="block text-center text-xs font-semibold text-slate-500 hover:text-slate-900"
              >
                Continue browsing events
              </Link>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}