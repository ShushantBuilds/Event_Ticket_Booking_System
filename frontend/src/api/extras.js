import { apiClient } from "./client";

export async function fetchNotifications() {
  const { data } = await apiClient.get("/notifications");
  return data;
}

export async function markNotificationRead(notificationId) {
  const { data } = await apiClient.post(`/notifications/${notificationId}/read`);
  return data;
}

export async function markAllNotificationsRead() {
  const { data } = await apiClient.post("/notifications/read-all");
  return data;
}

export async function fetchSavedEvents() {
  const { data } = await apiClient.get("/saved-events");
  return data;
}

export async function toggleEventSaved(eventId) {
  const { data } = await apiClient.post(`/events/${eventId}/save`);
  return data;
}

export async function updateMyProfile(payload) {
  const { data } = await apiClient.patch("/auth/me", payload);
  return data;
}

export async function changeMyPassword(payload) {
  const { data } = await apiClient.post("/auth/change-password", payload);
  return data;
}

export async function serverLogout(refreshToken) {
  if (!refreshToken) return;
  await apiClient.post("/auth/logout", { refresh: refreshToken });
}