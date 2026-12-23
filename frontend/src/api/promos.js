import { apiClient } from "./client";

export async function previewEventPromo(eventId, tickets, promoCode) {
  const { data } = await apiClient.post(`/events/${eventId}/promo-preview`, {
    tickets,
    promo_code: promoCode,
  });
  return data;
}

export async function fetchAdminPromos(page = 1) {
  const { data } = await apiClient.get("/admin/promos", { params: { page } });
  return data;
}

export async function createAdminPromo(payload) {
  const { data } = await apiClient.post("/admin/promos", payload);
  return data;
}

export async function updateAdminPromo(promoId, payload) {
  const { data } = await apiClient.patch(`/admin/promos/${promoId}`, payload);
  return data;
}

export async function deleteAdminPromo(promoId) {
  await apiClient.delete(`/admin/promos/${promoId}`);
}