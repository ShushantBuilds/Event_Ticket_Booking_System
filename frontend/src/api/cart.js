import { apiClient } from "./client";
import { createIdempotencyKey } from "./payments";

export async function fetchCart() {
  const { data } = await apiClient.get("/cart");
  return data;
}

export async function addCartItem(eventId, tickets = 1) {
  const { data } = await apiClient.post("/cart/items", {
    event_id: eventId,
    tickets,
  });
  return data;
}

export async function updateCartItemQty(itemId, tickets) {
  const { data } = await apiClient.patch(`/cart/items/${itemId}`, { tickets });
  return data;
}

export async function removeCartItem(itemId) {
  const { data } = await apiClient.delete(`/cart/items/${itemId}`);
  return data;
}

export async function clearCart() {
  const { data } = await apiClient.delete("/cart");
  return data;
}

export async function previewCartPromo(promoCode) {
  const { data } = await apiClient.post("/cart/promo-preview", {
    promo_code: promoCode,
  });
  return data;
}

export async function createCheckoutOrder(
  promoCode = "",
  idempotencyKey = createIdempotencyKey()
) {
  const payload = {};
  if (promoCode && promoCode.trim()) {
    payload.promo_code = promoCode.trim();
  }
  const { data } = await apiClient.post("/checkout/orders", payload, {
    headers: { "Idempotency-Key": idempotencyKey },
  });
  return data;
}

export async function fetchCheckoutOrder(orderId) {
  const { data } = await apiClient.get(`/checkout/orders/${orderId}`);
  return data;
}

export async function verifyRazorpayPayment(orderId, razorpayResponse) {
  const { data } = await apiClient.post(`/checkout/orders/${orderId}/verify`, {
    razorpay_order_id: razorpayResponse.razorpay_order_id,
    razorpay_payment_id: razorpayResponse.razorpay_payment_id,
    razorpay_signature: razorpayResponse.razorpay_signature,
  });
  return data;
}

export async function releaseCheckoutOrder(orderId) {
  const { data } = await apiClient.post(`/checkout/orders/${orderId}/release`);
  return data;
}