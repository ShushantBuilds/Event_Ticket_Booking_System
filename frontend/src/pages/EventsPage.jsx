import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Search,
  SlidersHorizontal,
  RotateCcw,
  AlertCircle,
  CalendarX2,
  ShoppingCart,
  ArrowRight,
  Heart,
} from "lucide-react";
import { fetchUpcomingEvents, searchEvents } from "../api/events";
import { fetchSavedEvents, toggleEventSaved } from "../api/extras";
import { extractApiError } from "../api/client";
import { useCart } from "../context/CartContext";
import { EventCard } from "../components/EventCard";
import { formatCurrency } from "../utils/formatters";

const INITIAL_FILTERS = {
  name: "",
  venue: "",
  category: "",
  start_date: "",
  end_date: "",
  min_price: "",
  max_price: "",
};

const CATEGORIES = ["", "concert", "conference", "sports", "theatre"];

export function EventsPage() {
  const { cart, addToCart, setItemQuantity } = useCart();

  const [events, setEvents] = useState([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [hasPrev, setHasPrev] = useState(false);

  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState(INITIAL_FILTERS);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [savedIds, setSavedIds] = useState(() => new Set());
  const [savedOnly, setSavedOnly] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyEventId, setBusyEventId] = useState(null);

  const hasActiveFilters = Object.values(appliedFilters).some((v) => v !== "");

  const cartByEventId = useMemo(() => {
    const map = new Map();
    for (const item of cart.items || []) {
      map.set(item.event.id, item);
    }
    return map;
  }, [cart.items]);

  const loadEvents = useCallback(async (activeFilters, targetPage) => {
    setLoading(true);
    setError("");
    try {
      const usingSearch = Object.values(activeFilters).some((v) => v !== "");
      const data = usingSearch
        ? await searchEvents(activeFilters, targetPage)
        : await fetchUpcomingEvents(targetPage);

      setEvents(data.results || []);
      setCount(data.count || 0);
      setHasNext(Boolean(data.next));
      setHasPrev(Boolean(data.previous));
    } catch (err) {
      setError(extractApiError(err, "Failed to load events."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadEvents(appliedFilters, page);
  }, [appliedFilters, page, loadEvents]);

  useEffect(() => {
    let active = true;
    async function loadSaved() {
      try {
        const data = await fetchSavedEvents();
        if (active && Array.isArray(data?.event_ids)) {
          setSavedIds(new Set(data.event_ids));
        }
      } catch {
        // Non-blocking: wishlist fails silently if unavailable
      }
    }
    loadSaved();
    return () => {
      active = false;
    };
  }, []);

  const handleToggleSave = async (eventId) => {
    const wasSaved = savedIds.has(eventId);
    setSavedIds((prev) => {
      const next = new Set(prev);
      if (wasSaved) next.delete(eventId);
      else next.add(eventId);
      return next;
    });

    try {
      const result = await toggleEventSaved(eventId);
      setSavedIds((prev) => {
        const next = new Set(prev);
        if (result.saved) next.add(eventId);
        else next.delete(eventId);
        return next;
      });
    } catch (err) {
      setSavedIds((prev) => {
        const next = new Set(prev);
        if (wasSaved) next.add(eventId);
        else next.delete(eventId);
        return next;
      });
      setError(extractApiError(err, "Could not update saved events."));
    }
  };

  const handleFilterChange = (e) => {
    setFilters((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    setAppliedFilters({ ...filters });
  };

  const handleReset = () => {
    setFilters(INITIAL_FILTERS);
    setAppliedFilters(INITIAL_FILTERS);
    setSavedOnly(false);
    setPage(1);
  };

  const handleAddToCart = async (ev) => {
    setBusyEventId(ev.id);
    setError("");
    try {
      await addToCart(ev.id, 1);
    } catch (err) {
      setError(extractApiError(err, "Could not add ticket to cart."));
    } finally {
      setBusyEventId(null);
    }
  };

  const handleUpdateCartQty = async (cartItem, nextQty) => {
    setBusyEventId(cartItem.event.id);
    setError("");
    try {
      await setItemQuantity(cartItem.id, nextQty);
    } catch (err) {
      setError(extractApiError(err, "Could not update cart quantity."));
    } finally {
      setBusyEventId(null);
    }
  };

  const displayedEvents = savedOnly
    ? events.filter((ev) => savedIds.has(ev.id))
    : events;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Upcoming Events
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Add tickets across events to your cart and complete payment securely
            with Razorpay.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setSavedOnly((prev) => !prev)}
            aria-pressed={savedOnly}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
              savedOnly
                ? "border-rose-300 bg-rose-50 text-rose-700"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            <Heart className={`h-3.5 w-3.5 ${savedOnly ? "fill-current" : ""}`} />
            <span>Saved ({savedIds.size})</span>
          </button>
          <span className="font-mono-num inline-flex rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-600">
            {savedOnly ? displayedEvents.length : count}{" "}
            {(savedOnly ? displayedEvents.length : count) === 1
              ? "event"
              : "events"}{" "}
            found
          </span>
        </div>
      </div>

      {/* Live Cart Quick-Checkout Banner */}
      {cart.total_tickets > 0 && (
        <div
          role="status"
          className="flex flex-col justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 sm:flex-row sm:items-center"
        >
          <div className="flex items-center gap-2.5 text-sm text-emerald-950">
            <ShoppingCart className="h-4 w-4 shrink-0 text-emerald-700" />
            <span>
              <strong className="font-mono-num">{cart.total_tickets}</strong>{" "}
              {cart.total_tickets === 1 ? "ticket" : "tickets"} in your cart
              &middot; Subtotal{" "}
              <strong className="font-mono-num">
                {formatCurrency(cart.subtotal_price)}
              </strong>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to="/cart"
              className="rounded-xl border border-emerald-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-50"
            >
              View Cart
            </Link>
            <Link
              to="/checkout"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <span>Checkout</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      )}

      {/* Search & Filter Panel */}
      <form
        onSubmit={handleSearchSubmit}
        className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5"
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-4">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              name="name"
              value={filters.name}
              onChange={handleFilterChange}
              placeholder="Search event name..."
              aria-label="Search event name"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="md:col-span-3">
            <input
              type="text"
              name="venue"
              value={filters.venue}
              onChange={handleFilterChange}
              placeholder="Venue or city..."
              aria-label="Filter by venue"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <select
              name="category"
              value={filters.category}
              onChange={handleFilterChange}
              aria-label="Filter by category"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2.5 text-sm capitalize text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
            >
              {CATEGORIES.map((cat) => (
                <option key={cat || "all"} value={cat}>
                  {cat
                    ? cat.charAt(0).toUpperCase() + cat.slice(1)
                    : "All categories"}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 md:col-span-3">
            <button
              type="button"
              onClick={() => setShowAdvanced((s) => !s)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors ${
                showAdvanced
                  ? "border-slate-900 bg-slate-100 text-slate-900"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span className="hidden lg:inline">Filters</span>
            </button>

            <button
              type="submit"
              className="flex-1 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800"
            >
              Search
            </button>

            {(hasActiveFilters || savedOnly) && (
              <button
                type="button"
                onClick={handleReset}
                title="Reset filters"
                aria-label="Reset filters"
                className="rounded-xl border border-slate-200 p-2.5 text-slate-500 hover:bg-slate-50 hover:text-slate-900"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {showAdvanced && (
          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="start_date"
                className="mb-1 block text-xs font-medium text-slate-500"
              >
                From date
              </label>
              <input
                id="start_date"
                type="date"
                name="start_date"
                value={filters.start_date}
                onChange={handleFilterChange}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="end_date"
                className="mb-1 block text-xs font-medium text-slate-500"
              >
                To date
              </label>
              <input
                id="end_date"
                type="date"
                name="end_date"
                value={filters.end_date}
                onChange={handleFilterChange}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="min_price"
                className="mb-1 block text-xs font-medium text-slate-500"
              >
                Min price (₹)
              </label>
              <input
                id="min_price"
                type="number"
                min="0"
                step="0.01"
                name="min_price"
                value={filters.min_price}
                onChange={handleFilterChange}
                placeholder="0"
                className="font-mono-num w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="max_price"
                className="mb-1 block text-xs font-medium text-slate-500"
              >
                Max price (₹)
              </label>
              <input
                id="max_price"
                type="number"
                min="0"
                step="0.01"
                name="max_price"
                value={filters.max_price}
                onChange={handleFilterChange}
                placeholder="5000"
                className="font-mono-num w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>
          </div>
        )}
      </form>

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
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {[...Array(6)].map((_, idx) => (
            <div
              key={idx}
              className="h-64 animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
            >
              <div className="h-5 w-24 rounded-full bg-slate-100" />
              <div className="mt-4 h-6 w-3/4 rounded-md bg-slate-100" />
              <div className="mt-3 h-4 w-1/2 rounded-md bg-slate-100" />
              <div className="mt-16 h-10 w-full rounded-xl bg-slate-100" />
            </div>
          ))}
        </div>
      ) : displayedEvents.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <CalendarX2 className="h-10 w-10 text-slate-400" />
          <h3 className="mt-3 text-base font-semibold text-slate-900">
            {savedOnly
              ? "No saved events on this page"
              : "No matching upcoming events"}
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            {savedOnly
              ? "Tap the heart icon on any event card to bookmark it for later."
              : "Try widening your date or price filters, or check back later."}
          </p>
          {(hasActiveFilters || savedOnly) && (
            <button
              type="button"
              onClick={handleReset}
              className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
            >
              {savedOnly ? "Show all events" : "Clear all filters"}
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {displayedEvents.map((event) => (
              <EventCard
                key={event.id}
                event={event}
                cartItem={cartByEventId.get(event.id) || null}
                onAddToCart={handleAddToCart}
                onUpdateCartQty={handleUpdateCartQty}
                busy={busyEventId === event.id}
                isSaved={savedIds.has(event.id)}
                onToggleSave={handleToggleSave}
              />
            ))}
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
    </div>
  );
}