import {
  Calendar,
  Heart,
  MapPin,
  Minus,
  Plus,
  ShoppingCart,
  Ticket,
  Users,
} from "lucide-react";
import { formatCurrency, formatEventDate } from "../utils/formatters";

const CATEGORY_STYLES = {
  concert: "bg-sky-50 text-sky-700 border-sky-200",
  conference: "bg-emerald-50 text-emerald-700 border-emerald-200",
  sports: "bg-amber-50 text-amber-800 border-amber-200",
  theatre: "bg-rose-50 text-rose-700 border-rose-200",
};

export function EventCard({
  event,
  onBookClick,
  cartItem = null,
  onAddToCart,
  onUpdateCartQty,
  busy = false,
  isSaved = false,
  onToggleSave = null,
}) {
  const hasStarted = new Date(event.date_time) <= new Date();
  const isSoldOut = event.seats_available <= 0;
  const isBookDisabled = hasStarted || isSoldOut;

  const categoryBadge =
    CATEGORY_STYLES[event.category?.toLowerCase()] ||
    "bg-slate-100 text-slate-700 border-slate-200";

  const seatStatus = isSoldOut
    ? { label: "Sold out", tone: "text-rose-700 bg-rose-50 border-rose-200" }
    : event.seats_available <= 15
      ? {
          label: `Only ${event.seats_available} left`,
          tone: "text-amber-800 bg-amber-50 border-amber-200",
        }
      : {
          label: `${event.seats_available} seats open`,
          tone: "text-emerald-700 bg-emerald-50 border-emerald-200",
        };

  const handlePrimaryAction = () => {
    if (onAddToCart) {
      onAddToCart(event);
    } else if (onBookClick) {
      onBookClick(event);
    }
  };

  return (
    <article className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 transition-all hover:border-slate-300 hover:shadow-sm">
      <div>
        <div className="mb-3 flex items-center justify-between gap-2">
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${categoryBadge}`}
          >
            {event.category}
          </span>
          <div className="flex items-center gap-1.5">
            <span className="font-mono-num text-xs font-medium text-slate-400">
              {event.event_code}
            </span>
            {onToggleSave && (
              <button
                type="button"
                onClick={() => onToggleSave(event.id)}
                aria-label={isSaved ? `Unsave ${event.name}` : `Save ${event.name}`}
                aria-pressed={isSaved}
                className={`rounded-lg p-1.5 transition-colors ${
                  isSaved
                    ? "bg-rose-50 text-rose-600"
                    : "text-slate-400 hover:bg-slate-100 hover:text-rose-500"
                }`}
              >
                <Heart className={`h-4 w-4 ${isSaved ? "fill-current" : ""}`} />
              </button>
            )}
          </div>
        </div>

        <h3 className="text-lg font-bold leading-snug text-slate-900">
          {event.name}
        </h3>

        <div className="mt-3 space-y-2 text-sm text-slate-600">
          <div className="flex items-start gap-2">
            <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
            <span>{formatEventDate(event.date_time)}</span>
          </div>
          <div className="flex items-start gap-2">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
            <span>{event.venue}</span>
          </div>
        </div>
      </div>

      <div className="mt-5 border-t border-slate-100 pt-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Per ticket
            </p>
            <p className="font-mono-num text-lg font-bold text-slate-900">
              {formatCurrency(event.ticket_price)}
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold ${seatStatus.tone}`}
          >
            <Users className="h-3.5 w-3.5" />
            {seatStatus.label}
          </span>
        </div>

        {!isBookDisabled && cartItem && onUpdateCartQty ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-1.5">
            <button
              type="button"
              disabled={busy}
              aria-label={`Decrease cart quantity for ${event.name}`}
              onClick={() => onUpdateCartQty(cartItem, cartItem.tickets - 1)}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-emerald-800 shadow-2xs transition-colors hover:bg-emerald-100 disabled:opacity-40"
            >
              <Minus className="h-4 w-4" />
            </button>
            <span className="font-mono-num text-xs font-bold text-emerald-900">
              {cartItem.tickets} in cart
            </span>
            <button
              type="button"
              disabled={busy || cartItem.tickets >= event.seats_available}
              aria-label={`Increase cart quantity for ${event.name}`}
              onClick={() => onUpdateCartQty(cartItem, cartItem.tickets + 1)}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-emerald-800 shadow-2xs transition-colors hover:bg-emerald-100 disabled:opacity-40"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={isBookDisabled || busy}
            onClick={handlePrimaryAction}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
          >
            {onAddToCart ? (
              <ShoppingCart className="h-4 w-4" />
            ) : (
              <Ticket className="h-4 w-4" />
            )}
            <span>
              {hasStarted
                ? "Event Started"
                : isSoldOut
                  ? "Sold Out"
                  : busy
                    ? "Adding..."
                    : onAddToCart
                      ? "Add to Cart"
                      : "Book Tickets"}
            </span>
          </button>
        )}
      </div>
    </article>
  );
}