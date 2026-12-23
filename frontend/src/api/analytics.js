import { apiClient } from "./client";

export async function fetchAdminAnalytics() {
  const { data } = await apiClient.get("/admin/analytics");
  return data;
}

export async function downloadEventAttendeesCsv(
  eventId,
  eventCode,
  status = "confirmed"
) {
  const response = await apiClient.get(
    `/admin/events/${eventId}/attendees/export`,
    {
      params: { status },
      responseType: "blob",
    }
  );

  const blob = new Blob([response.data], { type: "text/csv;charset=utf-8;" });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", `attendees-${eventCode}-${status}.csv`);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}