import { apiClient } from "./client";

export async function fetchMyBookings(page = 1) {
  const { data } = await apiClient.get("/bookings/me", { params: { page } });
  return data;
}

export async function cancelBooking(bookingId) {
  const { data } = await apiClient.post(`/bookings/${bookingId}/cancel`);
  return data;
}