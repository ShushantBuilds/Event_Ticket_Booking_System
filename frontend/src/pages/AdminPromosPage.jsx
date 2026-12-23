import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Plus,
  Tag,
  Trash2,
  Power,
} from "lucide-react";
import {
  createAdminPromo,
  deleteAdminPromo,
  fetchAdminPromos,
  updateAdminPromo,
} from "../api/promos";
import { fetchUpcomingEvents } from "../api/events";
import { extractApiError } from "../api/client";
import { formatCurrency, formatEventDate } from "../utils/formatters";

const INITIAL_FORM = {
  code: "",
  description: "",
  discount_type: "percentage",
  discount_value: "20",
  max_discount_amount: "",
  event: "",
  min_tickets: "1",
  max_redemptions: "50",
  per_user_limit: "1",
  valid_until: "",
};

export function AdminPromosPage() {
  const [promos, setPromos] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [form, setForm] = useState(INITIAL_FORM);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [promoData, eventData] = await Promise.all([
        fetchAdminPromos(1),
        fetchUpcomingEvents(1),
      ]);
      setPromos(promoData.results || []);
      setEvents(eventData.results || []);
    } catch (err) {
      setError(extractApiError(err, "Failed to load promo codes."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    setFeedback("");

    const payload = {
      code: form.code.trim().toUpperCase(),
      description: form.description.trim(),
      discount_type: form.discount_type,
      discount_value: form.discount_value,
      max_discount_amount:
        form.discount_type === "percentage" && form.max_discount_amount
          ? form.max_discount_amount
          : null,
      event: form.event || null,
      min_tickets: Number(form.min_tickets) || 1,
      max_redemptions: form.max_redemptions ? Number(form.max_redemptions) : null,
      per_user_limit: Number(form.per_user_limit) || 1,
      valid_until: form.valid_until ? new Date(form.valid_until).toISOString() : null,
      is_active: true,
    };

    try {
      const created = await createAdminPromo(payload);
      setPromos((prev) => [created, ...prev]);
      setForm(INITIAL_FORM);
      setFeedback(`Created promo code "${created.code}".`);
    } catch (err) {
      setError(extractApiError(err, "Could not create promo code."));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (promo) => {
    setError("");
    setFeedback("");
    try {
      const updated = await updateAdminPromo(promo.id, {
        is_active: !promo.is_active,
      });
      setPromos((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setFeedback(
        `${updated.code} is now ${updated.is_active ? "active" : "paused"}.`
      );
    } catch (err) {
      setError(extractApiError(err, "Could not update promo status."));
    }
  };

  const handleDelete = async (promo) => {
    if (!window.confirm(`Delete promo code "${promo.code}"?`)) return;
    setError("");
    setFeedback("");
    try {
      await deleteAdminPromo(promo.id);
      setPromos((prev) => prev.filter((item) => item.id !== promo.id));
      setFeedback(`Deleted promo code "${promo.code}".`);
    } catch (err) {
      setError(extractApiError(err, "Could not delete promo code."));
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Promo Codes &amp; Discounts
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Create percentage or flat discounts with concurrency-safe redemption
          caps, per-user limits, and optional event targeting.
        </p>
      </div>

      {feedback && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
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

      {/* Create Promo Form */}
      <form
        onSubmit={handleCreate}
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs"
      >
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
          <Plus className="h-4 w-4 text-emerald-600" />
          Create Promo Code
        </h2>

        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Code *
            </label>
            <input
              type="text"
              required
              maxLength={40}
              value={form.code}
              onChange={(e) =>
                setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))
              }
              placeholder="EARLY20"
              className="font-mono-num mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm uppercase focus:border-slate-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Discount Type
            </label>
            <select
              value={form.discount_type}
              onChange={(e) =>
                setForm((f) => ({ ...f, discount_type: e.target.value }))
              }
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
            >
              <option value="percentage">Percentage (%)</option>
              <option value="fixed">Fixed Amount (₹)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              {form.discount_type === "percentage" ? "Percent Off *" : "Amount Off (₹) *"}
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              max={form.discount_type === "percentage" ? "100" : undefined}
              required
              value={form.discount_value}
              onChange={(e) =>
                setForm((f) => ({ ...f, discount_value: e.target.value }))
              }
              className="font-mono-num mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Max Discount Cap (₹, optional)
            </label>
            <input
              type="number"
              step="0.01"
              min="1"
              disabled={form.discount_type !== "percentage"}
              value={form.max_discount_amount}
              onChange={(e) =>
                setForm((f) => ({ ...f, max_discount_amount: e.target.value }))
              }
              placeholder="e.g. 500"
              className="font-mono-num mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-50 focus:border-slate-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Scope (Event)
            </label>
            <select
              value={form.event}
              onChange={(e) => setForm((f) => ({ ...f, event: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
            >
              <option value="">All Events (Global)</option>
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.event_code} — {ev.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Global Redemption Cap
            </label>
            <input
              type="number"
              min="1"
              value={form.max_redemptions}
              onChange={(e) =>
                setForm((f) => ({ ...f, max_redemptions: e.target.value }))
              }
              placeholder="Unlimited if blank"
              className="font-mono-num mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Per-User Limit / Min Tickets
            </label>
            <div className="mt-1 grid grid-cols-2 gap-2">
              <input
                type="number"
                min="1"
                required
                value={form.per_user_limit}
                onChange={(e) =>
                  setForm((f) => ({ ...f, per_user_limit: e.target.value }))
                }
                title="Per-user limit"
                className="font-mono-num w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
              />
              <input
                type="number"
                min="1"
                required
                value={form.min_tickets}
                onChange={(e) =>
                  setForm((f) => ({ ...f, min_tickets: e.target.value }))
                }
                title="Minimum tickets"
                className="font-mono-num w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Expires At (optional)
            </label>
            <input
              type="datetime-local"
              value={form.valid_until}
              onChange={(e) =>
                setForm((f) => ({ ...f, valid_until: e.target.value }))
              }
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <input
            type="text"
            maxLength={255}
            value={form.description}
            onChange={(e) =>
              setForm((f) => ({ ...f, description: e.target.value }))
            }
            placeholder="Optional description (e.g. Early bird 20% off up to ₹500)"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm sm:max-w-md focus:border-slate-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            <Tag className="h-4 w-4" />
            {saving ? "Creating..." : "Create Promo"}
          </button>
        </div>
      </form>

      {/* Promo Codes Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3.5">Code &amp; Scope</th>
                <th className="px-5 py-3.5">Discount</th>
                <th className="px-5 py-3.5">Redemptions</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-slate-400">
                    Loading promo codes...
                  </td>
                </tr>
              ) : promos.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-slate-500">
                    No promo codes created yet.
                  </td>
                </tr>
              ) : (
                promos.map((promo) => (
                  <tr key={promo.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <span className="font-mono-num rounded-md bg-slate-900 px-2 py-0.5 text-xs font-bold text-white">
                        {promo.code}
                      </span>
                      <p className="mt-1 text-xs text-slate-600">
                        {promo.event_name
                          ? `${promo.event_code} — ${promo.event_name}`
                          : "All Events (Global)"}
                      </p>
                      {promo.description && (
                        <p className="text-[11px] text-slate-400">
                          {promo.description}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-xs">
                      <p className="font-mono-num font-bold text-slate-900">
                        {promo.discount_type === "percentage"
                          ? `${Number(promo.discount_value)}% OFF`
                          : `${formatCurrency(promo.discount_value)} OFF`}
                      </p>
                      {promo.max_discount_amount && (
                        <p className="text-slate-500">
                          Up to {formatCurrency(promo.max_discount_amount)}
                        </p>
                      )}
                      <p className="text-slate-400">
                        Min {promo.min_tickets} ticket(s) &middot; {promo.per_user_limit}/user
                      </p>
                    </td>
                    <td className="font-mono-num px-5 py-3.5 text-xs font-semibold text-slate-800">
                      {promo.redemptions_count} /{" "}
                      {promo.max_redemptions ?? "∞"}
                      {promo.valid_until && (
                        <p className="font-sans text-[11px] font-normal text-slate-400">
                          Ends {formatEventDate(promo.valid_until)}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          promo.is_active
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {promo.is_active ? "Active" : "Paused"}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleToggleActive(promo)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <Power className="h-3.5 w-3.5" />
                          {promo.is_active ? "Pause" : "Activate"}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(promo)}
                          aria-label={`Delete ${promo.code}`}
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
    </div>
  );
}