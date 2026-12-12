import { useState } from "react";
import { X, AlertCircle } from "lucide-react";
import { createEvent, updateEvent } from "../api/events";
import { extractApiError } from "../api/client";
import { toDateTimeLocalValue } from "../utils/formatters";

const CATEGORIES = ["concert", "conference", "sports", "theatre"];

export function AdminEventModal({ event, onClose, onSaved }) {
  const isEditing = Boolean(event);

  const [form, setForm] = useState({
    event_code: event?.event_code || "",
    name: event?.name || "",
    venue: event?.venue || "",
    category: event?.category || "concert",
    date_time: event ? toDateTimeLocalValue(event.date_time) : "",
    ticket_price: event?.ticket_price ?? "",
    seats_available: event?.seats_available ?? 100,
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const handleChange = (e) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
    if (error) setError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const payload = {
        ...form,
        date_time: new Date(form.date_time).toISOString(),
        ticket_price: Number(form.ticket_price).toFixed(2),
        seats_available: Number(form.seats_available),
      };
      const saved = isEditing
        ? await updateEvent(event.id, payload)
        : await createEvent(payload);
      onSaved(saved, isEditing);
    } catch (err) {
      setError(extractApiError(err, "Failed to save event."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[2px]"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">
            {isEditing ? "Edit Event" : "Create New Event"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Event Code
              </label>
              <input
                name="event_code"
                required
                value={form.event_code}
                onChange={handleChange}
                placeholder="CONF-2027-01"
                className="font-mono-num w-full rounded-xl border border-slate-200 px-3 py-2 text-sm uppercase focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Category
              </label>
              <select
                name="category"
                value={form.category}
                onChange={handleChange}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm capitalize focus:border-slate-900 focus:outline-none"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Event Name
            </label>
            <input
              name="name"
              required
              value={form.name}
              onChange={handleChange}
              placeholder="Indie Music Festival 2027"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Venue
            </label>
            <input
              name="venue"
              required
              value={form.venue}
              onChange={handleChange}
              placeholder="Holkar Stadium, Indore"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Date & Time
            </label>
            <input
              name="date_time"
              type="datetime-local"
              required
              value={form.date_time}
              onChange={handleChange}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Ticket Price (₹)
              </label>
              <input
                name="ticket_price"
                type="number"
                min="0"
                step="0.01"
                required
                value={form.ticket_price}
                onChange={handleChange}
                placeholder="999.00"
                className="font-mono-num w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Seats Available
              </label>
              <input
                name="seats_available"
                type="number"
                min="0"
                step="1"
                required
                value={form.seats_available}
                onChange={handleChange}
                className="font-mono-num w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex gap-2.5 pt-2">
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
              className="flex-1 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {submitting
                ? "Saving..."
                : isEditing
                  ? "Save Changes"
                  : "Create Event"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}