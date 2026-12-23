import { useCallback, useEffect, useState } from "react";
import {
  Search,
  SlidersHorizontal,
  RotateCcw,
  AlertCircle,
  CalendarX2,
} from "lucide-react";
import { fetchUpcomingEvents, searchEvents } from "../api/events";
import { extractApiError } from "../api/client";
import { EventCard } from "../components/EventCard";
import { BookingModal } from "../components/BookingModal";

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
  const [events, setEvents] = useState([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [hasPrev, setHasPrev] = useState(false);

  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState(INITIAL_FILTERS);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedEvent, setSelectedEvent] = useState(null);

  const hasActiveFilters = Object.values(appliedFilters).some((v) => v !== "");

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
    setPage(1);
  };

  const handleBooked = (eventId, ticketsBooked) => {
    setEvents((prev) =>
      prev.map((ev) =>
        ev.id === eventId
          ? {
              ...ev,
              seats_available: Math.max(0, ev.seats_available - ticketsBooked),
            }
          : ev
      )
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Upcoming Events
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Real-time seat availability backed by row-locked inventory
            protection.
          </p>
        </div>
        <span className="font-mono-num inline-flex self-start rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-600 sm:self-auto">
          {count} {count === 1 ? "event" : "events"} found
        </span>
      </div>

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

            {hasActiveFilters && (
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
      ) : events.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <CalendarX2 className="h-10 w-10 text-slate-400" />
          <h3 className="mt-3 text-base font-semibold text-slate-900">
            No matching upcoming events
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            Try widening your date or price filters, or check back later.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleReset}
              className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
            >
              Clear all filters
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {events.map((event) => (
              <EventCard
                key={event.id}
                event={event}
                onBookClick={(ev) => setSelectedEvent(ev)}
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

      {selectedEvent && (
        <BookingModal
          key={selectedEvent.id}
          event={selectedEvent}
          onClose={() => setSelectedEvent(null)}
          onBooked={handleBooked}
        />
      )}
    </div>
  );
}