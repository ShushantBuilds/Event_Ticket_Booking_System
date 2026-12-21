import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  QrCode,
  Search,
  Ticket,
  User,
  Calendar,
  XCircle,
  ShieldCheck,
} from "lucide-react";
import {
  checkInTicket,
  fetchCheckedInBookings,
  verifyTicketPass,
} from "../api/bookings";
import { extractApiError } from "../api/client";
import { formatEventDate } from "../utils/formatters";

const VALIDITY_STYLES = {
  valid: "border-emerald-200 bg-emerald-50 text-emerald-900",
  already_checked_in: "border-amber-200 bg-amber-50 text-amber-900",
  cancelled: "border-rose-200 bg-rose-50 text-rose-900",
};

export function AdminCheckInPage() {
  const [codeInput, setCodeInput] = useState("");
  const [verification, setVerification] = useState(null);
  const [verifying, setVerifying] = useState(false);
  const [checkingIn, setCheckingIn] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");

  // Recent check-ins feed
  const [recentCheckIns, setRecentCheckIns] = useState([]);
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [hasPrev, setHasPrev] = useState(false);
  const [loadingLog, setLoadingLog] = useState(true);

  // Optional native browser QR camera scanner
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const scanTimerRef = useRef(null);

  const loadCheckIns = useCallback(async (targetPage) => {
    setLoadingLog(true);
    try {
      const data = await fetchCheckedInBookings(targetPage);
      setRecentCheckIns(data.results || []);
      setHasNext(Boolean(data.next));
      setHasPrev(Boolean(data.previous));
    } catch (err) {
      setError(extractApiError(err, "Failed to load check-in history."));
    } finally {
      setLoadingLog(false);
    }
  }, []);

  useEffect(() => {
    loadCheckIns(page);
  }, [page, loadCheckIns]);

  const stopCamera = useCallback(() => {
    if (scanTimerRef.current) {
      clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const runVerification = useCallback(async (rawCode) => {
    const trimmed = rawCode.trim();
    if (!trimmed) return;
    setVerifying(true);
    setError("");
    setFeedback("");
    try {
      const result = await verifyTicketPass(trimmed);
      setVerification(result);
    } catch (err) {
      setVerification(null);
      setError(extractApiError(err, "Could not verify ticket pass."));
    } finally {
      setVerifying(false);
    }
  }, []);

  const handleVerifySubmit = (e) => {
    e.preventDefault();
    runVerification(codeInput);
  };

  const handleCheckIn = async (overrideCode) => {
    const targetCode = (overrideCode ?? codeInput).trim();
    if (!targetCode) return;

    setCheckingIn(true);
    setError("");
    setFeedback("");
    try {
      const checkedIn = await checkInTicket(targetCode);
      setFeedback(
        `Checked in ${checkedIn.customer?.full_name || "attendee"} (${
          checkedIn.tickets
        } ${checkedIn.tickets === 1 ? "ticket" : "tickets"}) for "${
          checkedIn.event.name
        }" — Pass ${checkedIn.pass_code}.`
      );
      setVerification({
        validity: "already_checked_in",
        can_check_in: false,
        message: "Pass just checked in successfully.",
        booking: checkedIn,
      });
      setCodeInput("");
      setPage(1);
      loadCheckIns(1);
    } catch (err) {
      setError(extractApiError(err, "Check-in failed."));
    } finally {
      setCheckingIn(false);
    }
  };

  const startCameraScanner = async () => {
    setError("");
    if (typeof window.BarcodeDetector === "undefined") {
      setError(
        "Live camera QR scanning requires Chrome/Edge BarcodeDetector support. Paste the QR payload or type the EP-XXXX-XXXX pass code above."
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      streamRef.current = stream;
      setCameraActive(true);

      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play();
        }
      }, 100);

      const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
      scanTimerRef.current = setInterval(async () => {
        if (!videoRef.current || videoRef.current.readyState < 2) return;
        try {
          const barcodes = await detector.detect(videoRef.current);
          if (barcodes.length > 0 && barcodes[0].rawValue) {
            const scanned = barcodes[0].rawValue;
            stopCamera();
            setCodeInput(scanned);
            runVerification(scanned);
          }
        } catch {
          // Ignore single-frame detection glitches
        }
      }, 400);
    } catch {
      stopCamera();
      setError("Camera access was denied or unavailable on this device.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Venue Gate Check-In
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Scan a signed QR e-ticket or enter a pass code (e.g.,{" "}
            <span className="font-mono-num font-semibold text-slate-800">
              EP-7F9A-3C2B
            </span>
            ) to verify and admit attendees once.
          </p>
        </div>

        <button
          type="button"
          onClick={cameraActive ? stopCamera : startCameraScanner}
          className="inline-flex items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 sm:self-auto"
        >
          {cameraActive ? (
            <>
              <CameraOff className="h-4 w-4 text-rose-600" />
              Stop Camera
            </>
          ) : (
            <>
              <Camera className="h-4 w-4 text-emerald-600" />
              Scan with Camera
            </>
          )}
        </button>
      </div>

      {/* Scanner Input Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
        <form
          onSubmit={handleVerifySubmit}
          className="flex flex-col gap-3 sm:flex-row"
        >
          <div className="relative flex-1">
            <QrCode className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              placeholder="Enter pass code (EP-XXXX-XXXX) or paste scanned QR token..."
              aria-label="Ticket pass code or QR token"
              className="font-mono-num w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-4 text-sm text-slate-900 focus:border-slate-400 focus:outline-none"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={verifying || !codeInput.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Search className="h-4 w-4" />
              {verifying ? "Verifying..." : "Verify"}
            </button>
            <button
              type="button"
              disabled={checkingIn || !codeInput.trim()}
              onClick={() => handleCheckIn()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <ShieldCheck className="h-4 w-4" />
              {checkingIn ? "Admitting..." : "Admit Now"}
            </button>
          </div>
        </form>

        {cameraActive && (
          <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
            <video
              ref={videoRef}
              muted
              playsInline
              className="mx-auto max-h-64 w-full object-cover"
            />
            <p className="py-2 text-center text-xs text-slate-300">
              Point camera at the attendee&apos;s QR code...
            </p>
          </div>
        )}
      </div>

      {feedback && (
        <div
          role="status"
          className="flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>{feedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback("")}
            className="text-xs font-semibold text-emerald-700 hover:text-emerald-900"
          >
            Dismiss
          </button>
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

      {/* Verification Preview Result */}
      {verification?.booking && (
        <div
          className={`rounded-2xl border p-5 ${
            VALIDITY_STYLES[verification.validity] || VALIDITY_STYLES.cancelled
          }`}
        >
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-bold">
                {verification.can_check_in ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                ) : (
                  <XCircle className="h-5 w-5 text-rose-600" />
                )}
                <span>{verification.message}</span>
              </div>
              <h2 className="text-lg font-bold text-slate-900">
                {verification.booking.event.name}
              </h2>
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-700">
                <span className="inline-flex items-center gap-1.5">
                  <User className="h-3.5 w-3.5" />
                  {verification.booking.customer?.full_name} (
                  {verification.booking.customer?.email})
                </span>
                <span className="font-mono-num inline-flex items-center gap-1.5 font-semibold">
                  <Ticket className="h-3.5 w-3.5" />
                  Admits {verification.booking.tickets}{" "}
                  {verification.booking.tickets === 1 ? "guest" : "guests"}
                </span>
                <span className="font-mono-num font-semibold">
                  Pass: {verification.booking.pass_code}
                </span>
              </div>
              {verification.booking.checked_in_at && (
                <p className="text-xs font-medium">
                  Checked in at{" "}
                  {formatEventDate(verification.booking.checked_in_at)}
                  {verification.booking.checked_in_by_name
                    ? ` by ${verification.booking.checked_in_by_name}`
                    : ""}
                </p>
              )}
            </div>

            {verification.can_check_in && (
              <button
                type="button"
                disabled={checkingIn}
                onClick={() => handleCheckIn(verification.booking.pass_code)}
                className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {checkingIn ? "Admitting..." : "Confirm Check-In"}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Recent Check-Ins Log */}
      <section className="space-y-3">
        <h2 className="text-base font-bold text-slate-900">
          Recent Gate Check-Ins
        </h2>

        {loadingLog ? (
          <div className="space-y-2">
            {[...Array(3)].map((_, idx) => (
              <div
                key={idx}
                className="h-20 animate-pulse rounded-2xl border border-slate-200 bg-white"
              />
            ))}
          </div>
        ) : recentCheckIns.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center text-sm text-slate-500">
            No attendees checked in yet. Verified entries will appear here in
            real time.
          </div>
        ) : (
          <>
            <div className="space-y-2.5">
              {recentCheckIns.map((item) => (
                <article
                  key={item.id}
                  className="flex flex-col justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-num rounded-md bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-800">
                        {item.pass_code}
                      </span>
                      <span className="text-sm font-bold text-slate-900">
                        {item.event.name}
                      </span>
                      <span className="text-xs text-slate-500">
                        ({item.tickets}{" "}
                        {item.tickets === 1 ? "guest" : "guests"})
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <User className="h-3.5 w-3.5" />
                        {item.customer?.full_name} ({item.customer?.email})
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5" />
                        Checked in {formatEventDate(item.checked_in_at)}
                      </span>
                    </div>
                  </div>
                  {item.checked_in_by_name && (
                    <span className="text-xs font-medium text-emerald-700">
                      By {item.checked_in_by_name}
                    </span>
                  )}
                </article>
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
      </section>
    </div>
  );
}