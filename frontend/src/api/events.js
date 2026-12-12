import { apiClient } from "./client";

export async function fetchUpcomingEvents(page = 1) {
  const { data } = await apiClient.get("/events", { params: { page } });
  return data;
}

export async function searchEvents(filters, page = 1) {
  const params = { page };
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== "" && value !== null && value !== undefined) {
      params[key] = value;
    }
  });
  const { data } = await apiClient.get("/events/search", { params });
  return data;
}

export async function createEvent(payload) {
  const { data } = await apiClient.post("/events", payload);
  return data;
}

export async function updateEvent(eventId, payload) {
  const { data } = await apiClient.put(`/events/${eventId}`, payload);
  return data;
}

export async function deleteEvent(eventId) {
  await apiClient.delete(`/events/${eventId}`);
}

export async function addEventSeats(eventId, seats) {
  const { data } = await apiClient.post(`/events/${eventId}/add-seats`, {
    seats: Number(seats),
  });
  return data;
}

export async function bookEventTickets(eventId, tickets) {
  const { data } = await apiClient.post(`/events/${eventId}/book`, {
    tickets: Number(tickets),
  });
  return data;
}