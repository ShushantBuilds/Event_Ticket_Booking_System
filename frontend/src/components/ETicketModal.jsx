import { useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  Calendar,
  MapPin,
  Ticket,
  CheckCircle2,
  Copy,
  Check,
  Printer,
  X,
  ShieldCheck,
} from "lucide-react";
import { formatCurrency, formatEventDate } from "../utils/formatters";

export function ETicketModal({ booking, onClose }) {
  const [copied, setCopied] = useState(false);
  const qrContainerRef = useRef(null);

  if (!booking) return null;

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(booking.pass_code || "");
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored if clipboard permissions are blocked
    }
  };

  const handlePrintPdf = () => {
    const svgMarkup = qrContainerRef.current?.innerHTML || "";
    const printWindow = window.open("", "_blank", "width=720,height=840");
    if (!printWindow) return;

    printWindow.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>EventPulse E-Ticket — ${booking.pass_code}</title>
          <style>
            body { font-family: system-ui, -apple-system, sans-serif; padding: 32px; color: #0f172a; background: #f8fafc; }
            .ticket { max-width: 560px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; }
            .header { background: #0f172a; color: #ffffff; padding: 24px; }
            .brand { font-size: 12px; text-transform: uppercase; letter-spacing: 0.12em; color: #34d399; font-weight: 700; }
            .title { font-size: 22px; font-weight: 700; margin: 8px 0 4px; }
            .code { font-family: monospace; font-size: 13px; color: #cbd5e1; }
            .body { padding: 24px; display: flex; justify-content: space-between; gap: 24px; align-items: center; }
            .meta p { margin: 8px 0; font-size: 14px; color: #334155; }
            .meta strong { color: #0f172a; }
            .qr { text-align: center; padding: 14px; border: 1px dashed #cbd5e1; border-radius: 12px; }
            .pass { font-family: monospace; font-size: 16px; font-weight: 700; letter-spacing: 0.08em; margin-top: 10px; }
            .footer { border-top: 1px solid #e2e8f0; padding: 14px 24px; font-size: 12px; color: #64748b; display: flex; justify-content: space-between; }
            @media print { body { background: #ffffff; padding: 0; } }
          </style>
        </head>
        <body>
          <div class="ticket">
            <div class="header">
              <div class="brand">EventPulse Official E-Ticket</div>
              <div class="title">${booking.event.name}</div>
              <div class="code">${booking.event.event_code}</div>
            </div>
            <div class="body">
              <div class="meta">
                <p><strong>Date:</strong> ${formatEventDate(booking.event.date_time)}</p>
                <p><strong>Venue:</strong> ${booking.event.venue}</p>
                <p><strong>Admits:</strong> ${booking.tickets} ${booking.tickets === 1 ? "Guest" : "Guests"}</p>
                <p><strong>Amount Paid:</strong> ${formatCurrency(booking.total_price)}</p>
                <p><strong>Status:</strong> ${booking.is_checked_in ? "Checked In" : "Valid Confirmed Pass"}</p>
              </div>
              <div class="qr">
                ${svgMarkup}
                <div class="pass">${booking.pass_code}</div>
              </div>
            </div>
            <div class="footer">
              <span>Booking ID: ${booking.id}</span>
              <span>Present QR or Pass Code at entry</span>
            </div>
          </div>
          <script>window.onload = () => { window.print(); };</script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="eticket-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Ticket Header */}
        <div className="bg-slate-900 px-6 py-5 text-white">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                <ShieldCheck className="h-3.5 w-3.5" />
                Verified EventPulse Pass
              </span>
              <h2 id="eticket-modal-title" className="mt-1 text-lg font-bold">
                {booking.event.name}
              </h2>
              <p className="font-mono-num text-xs text-slate-400">
                {booking.event.event_code}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close e-ticket"
              className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* QR & Pass Code */}
        <div className="p-6">
          <div className="flex flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-5">
            {booking.qr_payload && (
              <div
                ref={qrContainerRef}
                className="rounded-xl bg-white p-3 shadow-xs ring-1 ring-slate-200"
              >
                <QRCodeSVG
                  value={booking.qr_payload}
                  size={176}
                  level="M"
                  includeMargin={false}
                />
              </div>
            )}

            <p className="mt-4 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Gate Pass Code
            </p>
            <div className="mt-1 flex items-center gap-2">
              <span className="font-mono-num text-xl font-bold tracking-widest text-slate-900">
                {booking.pass_code}
              </span>
              <button
                type="button"
                onClick={handleCopyCode}
                title="Copy pass code"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </>
                )}
              </button>
            </div>

            <div className="mt-3">
              {booking.is_checked_in ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Checked in {formatEventDate(booking.checked_in_at)}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Valid for Entry
                </span>
              )}
            </div>
          </div>

          {/* Event Details */}
          <div className="mt-4 space-y-2 text-sm text-slate-600">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 shrink-0 text-slate-400" />
              <span>{formatEventDate(booking.event.date_time)}</span>
            </div>
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 shrink-0 text-slate-400" />
              <span>{booking.event.venue}</span>
            </div>
            <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                <Ticket className="h-4 w-4 text-slate-400" />
                Admits {booking.tickets}{" "}
                {booking.tickets === 1 ? "guest" : "guests"}
              </span>
              <span className="font-mono-num font-semibold text-slate-900">
                Paid {formatCurrency(booking.total_price)}
              </span>
            </div>
          </div>

          {/* Actions */}
          <div className="mt-6 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={handlePrintPdf}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-4 w-4" />
              Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}