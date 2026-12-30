import { apiClient } from "./client";

export function createIdempotencyKey() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

export async function createCheckoutHold(
  eventId,
  tickets,
  promoCode = "",
  idempotencyKey = createIdempotencyKey()
) {
  const payload = { tickets };
  if (promoCode && promoCode.trim()) {
    payload.promo_code = promoCode.trim();
  }
  const { data } = await apiClient.post(
    `/events/${eventId}/checkout/hold`,
    payload,
    { headers: { "Idempotency-Key": idempotencyKey } }
  );
  return data;
}

export async function confirmHoldPayment(
  bookingId,
  paymentPayload,
  idempotencyKey = createIdempotencyKey()
) {
  const { data } = await apiClient.post(
    `/payments/${bookingId}/confirm`,
    paymentPayload,
    { headers: { "Idempotency-Key": idempotencyKey } }
  );
  return data;
}

export async function releaseCheckoutHold(bookingId) {
  const { data } = await apiClient.post(`/payments/${bookingId}/release-hold`);
  return data;
}