import { useCallback, useEffect, useState } from "react";
import {
  Plus,
  Pencil,
  Trash2,
  Armchair,
  AlertCircle,
  CheckCircle2,
  X,
} from "lucide-react";
import {
  addEventSeats,
  deleteEvent,
  fetchUpcomingEvents,
} from "../api/events";
import { extractApiError } from "../api/client";
import { AdminEventModal } from "../components/AdminEventModal";
import { formatCurrency, formatEventDate } from "../utils/formatters";

export function AdminPage() {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");

  const [modalState, setModalState] = useState({ open: false, event: null });
  const [seatModalEvent, setSeatModalEvent] = useState(null);
  const [seatsToAdd, setSeatsToAdd] = useState(50);
  const [addingSeats, setAddingSeats] = useState(false);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await fetchUpcomingEvents(1);
      setEvents(data.results || []);
    } catch (err) {
      setError(extractApiError(err, "Failed to load events."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  const handleSaved = (savedEvent, isEditing) => {
    setModalState({ open: false, event: null });
    setFeedback(
      isEditing
        ? `Updated "${savedEvent.name}".`
        : `Created "${savedEvent.name}" (${savedEvent.event_code}).`
    );
    loadEvents();
  };

  const handleDelete = async (event) => {
    if (!window.confirm(`Delete "${event.name}" (${event.event_code})?`)) {
      return;
    }
    setError("");
    setFeedback("");
    try {
      await deleteEvent(event.id);
      setEvents((prev) => prev.filter((item) => item.id !== event.id));
      setFeedback(`Deleted "${event.name}".`);
    } catch (err) {
      setError(extractApiError(err, "Failed to delete event."));
    }
  };

  const handleAddSeatsSubmit = async (e) => {
    e.preventDefault();
    if (!seatModalEvent) return;
    setAddingSeats(true);
    setError("");
    try {
      const updated = await addEventSeats(seatModalEvent.id, seatsToAdd);
      setEvents((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setFeedback(
        `Added ${seatsToAdd} seats to "${updated.name}" (now ${updated.seats_available} available).`
      );
      setSeatModalEvent(null);
      setSeatsToAdd(50);
    } catch (err) {
      setError(extractApiError(err, "Failed to add seats."));
    } finally {
      setAddingSeats(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Admin Event Studio
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Create events, adjust schedules or pricing, restock seat capacity, and remove listings.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModalState({ open: true, event: null })}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800"
        >
          <Plus className="h-4 w-4" />
          <span>Add Event</span>
        </button>
      </div>

      {feedback && (
        <div className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{feedback}</span>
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

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3.5">Event</th>
                <th className="px-5 py-3.5">Schedule & Venue</th>
                <th className="px-5 py-3.5">Price</th>
                <th className="px-5 py-3.5">Seats</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-slate-400">
                    Loading events...
                  </td>
                </tr>
              ) : events.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-slate-500">
                    No upcoming events yet. Click &ldquo;Add Event&rdquo; to publish one.
                  </td>
                </tr>
              ) : (
                events.map((event) => (
                  <tr key={event.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-4">
                      <p className="font-mono-num text-xs font-semibold text-slate-400">
                        {event.event_code}
                      </p>
                      <p className="font-semibold text-slate-900">{event.name}</p>
                      <span className="mt-0.5 inline-block rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium capitalize text-slate-600">
                        {event.category}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-slate-600">
                      <p className="font-medium text-slate-800">
                        {formatEventDate(event.date_time)}
                      </p>
                      <p className="text-xs text-slate-500">{event.venue}</p>
                    </td>
                    <td className="font-mono-num px-5 py-4 font-semibold text-slate-900">
                      {formatCurrency(event.ticket_price)}
                    </td>
                    <td className="px-5 py-4">
                      <span
                        className={`font-mono-num inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          event.seats_available === 0
                            ? "bg-rose-50 text-rose-700"
                            : "bg-emerald-50 text-emerald-700"
                        }`}
                      >
                        {event.seats_available}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSeatModalEvent(event);
                            setSeatsToAdd(50);
                          }}
                          title="Add seats"
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                        >
                          <Armchair className="h-3.5 w-3.5" />
                          <span>+ Seats</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setModalState({ open: true, event })}
                          title="Edit event"
                          aria-label={`Edit ${event.name}`}
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(event)}
                          title="Delete event"
                          aria-label={`Delete ${event.name}`}
                          className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalState.open && (
        <AdminEventModal
          event={modalState.event}
          onClose={() => setModalState({ open: false, event: null })}
          onSaved={handleSaved}
        />
      )}

      {seatModalEvent && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[2px]"
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                Add Seats — {seatModalEvent.event_code}
              </h2>
              <button
                type="button"
                onClick={() => setSeatModalEvent(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Current availability: {seatModalEvent.seats_available} seats
            </p>
            <form onSubmit={handleAddSeatsSubmit} className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Additional seats to release
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={seatsToAdd}
                  onChange={(e) => setSeatsToAdd(Number(e.target.value))}
                  className="font-mono-num w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setSeatModalEvent(null)}
                  className="flex-1 rounded-xl border border-slate-200 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={addingSeats}
                  className="flex-1 rounded-xl bg-emerald-600 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {addingSeats ? "Adding..." : "Add Seats"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}