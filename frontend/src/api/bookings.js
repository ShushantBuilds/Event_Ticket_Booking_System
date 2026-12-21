import { apiClient } from "./client";

export async function fetchMyBookings(page = 1, tab = "") {
  const params = { page };
  if (tab) {
    params.tab = tab;
  }
  const { data } = await apiClient.get("/bookings/me", { params });
  return data;
}

export async function cancelBooking(bookingId) {
  const { data } = await apiClient.post(`/bookings/${bookingId}/cancel`);
  return data;
}

export async function fetchAdminCancellations(page = 1, refundStatus = "") {
  const params = { page };
  if (refundStatus) {
    params.refund_status = refundStatus;
  }
  const { data } = await apiClient.get("/admin/cancellations", { params });
  return data;
}

export async function releaseBookingRefund(bookingId, note = "") {
  const { data } = await apiClient.post(
    `/admin/bookings/${bookingId}/release-refund`,
    { note }
  );
  return data;
}

export async function verifyTicketPass(code) {
  const { data } = await apiClient.get("/admin/check-in/verify", {
    params: { code },
  });
  return data;
}

export async function checkInTicket(code) {
  const { data } = await apiClient.post("/admin/check-in", { code });
  return data;
}

export async function fetchCheckedInBookings(page = 1, eventId = "") {
  const params = { page };
  if (eventId) {
    params.event_id = eventId;
  }
  const { data } = await apiClient.get("/admin/check-ins", { params });
  return data;
}