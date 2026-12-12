import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

import { EventCard } from "../components/EventCard";
import { EventsPage } from "../pages/EventsPage";
import { MyBookingsPage } from "../pages/MyBookingsPage";
import * as eventsApi from "../api/events";
import * as bookingsApi from "../api/bookings";

vi.mock("../api/events");
vi.mock("../api/bookings");

const FUTURE_ISO = new Date(Date.now() + 86400000 * 5).toISOString();
const PAST_ISO = new Date(Date.now() - 86400000).toISOString();

describe("EventCard availability states", () => {
  it("disables Book button when event is sold out", () => {
    render(
      <EventCard
        event={{
          id: "ev-1",
          event_code: "SOLD-01",
          name: "Sold Out Gala",
          venue: "Prithvi Theatre",
          category: "theatre",
          date_time: FUTURE_ISO,
          ticket_price: "599.00",
          seats_available: 0,
        }}
        onBookClick={vi.fn()}
      />
    );

    const btn = screen.getByRole("button", { name: /sold out/i });
    expect(btn).toBeDisabled();
  });

  it("disables Book button when event has already started", () => {
    render(
      <EventCard
        event={{
          id: "ev-2",
          event_code: "PAST-01",
          name: "Past Rock Show",
          venue: "Indore Arena",
          category: "concert",
          date_time: PAST_ISO,
          ticket_price: "799.00",
          seats_available: 40,
        }}
        onBookClick={vi.fn()}
      />
    );

    const btn = screen.getByRole("button", { name: /event started/i });
    expect(btn).toBeDisabled();
  });

  it("enables Book button when seats are available for an upcoming event", () => {
    render(
      <EventCard
        event={{
          id: "ev-3",
          event_code: "OPEN-01",
          name: "Django Summit",
          venue: "Bengaluru",
          category: "conference",
          date_time: FUTURE_ISO,
          ticket_price: "2499.00",
          seats_available: 25,
        }}
        onBookClick={vi.fn()}
      />
    );

    const btn = screen.getByRole("button", { name: /book tickets/i });
    expect(btn).toBeEnabled();
  });
});

describe("EventsPage search and booking flow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("lists events, searches by name, and books tickets via modal", async () => {
    const user = userEvent.setup();
    const sampleEvent = {
      id: "ev-10",
      event_code: "CONC-10",
      name: "Acoustic Sunset Sessions",
      venue: "Indore",
      category: "concert",
      date_time: FUTURE_ISO,
      ticket_price: "800.00",
      seats_available: 10,
    };

    eventsApi.fetchUpcomingEvents.mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [sampleEvent],
    });
    eventsApi.searchEvents.mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [sampleEvent],
    });
    eventsApi.bookEventTickets.mockResolvedValue({
      id: "bk-10",
      tickets: 2,
      total_price: "1600.00",
      status: "confirmed",
    });

    render(<EventsPage />);

    expect(await screen.findByText("Acoustic Sunset Sessions")).toBeInTheDocument();

    await user.type(screen.getByLabelText(/search event name/i), "Acoustic");
    await user.click(screen.getByRole("button", { name: /^search$/i }));

    await waitFor(() => {
      expect(eventsApi.searchEvents).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Acoustic" }),
        1
      );
    });

    await user.click(screen.getByRole("button", { name: /book tickets/i }));
    await user.click(screen.getByLabelText(/increase tickets/i));
    await user.click(screen.getByRole("button", { name: /confirm booking/i }));

    expect(await screen.findByText(/booking confirmed/i)).toBeInTheDocument();
    expect(eventsApi.bookEventTickets).toHaveBeenCalledWith("ev-10", 2);
  });
});

describe("MyBookingsPage cancellation flow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders Cancel button only for cancellable bookings and updates status on cancel", async () => {
    const user = userEvent.setup();
    const confirmedBooking = {
      id: "bk-1",
      tickets: 2,
      total_price: "1600.00",
      booked_at: FUTURE_ISO,
      status: "confirmed",
      can_cancel: true,
      event: {
        id: "ev-1",
        event_code: "CONC-01",
        name: "Indie Night",
        venue: "Indore",
        date_time: FUTURE_ISO,
      },
    };
    const cancelledBooking = {
      ...confirmedBooking,
      status: "cancelled",
      can_cancel: false,
    };

    bookingsApi.fetchMyBookings.mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [confirmedBooking],
    });
    bookingsApi.cancelBooking.mockResolvedValue(cancelledBooking);

    render(
      <MemoryRouter>
        <MyBookingsPage />
      </MemoryRouter>
    );

    const cancelBtn = await screen.findByRole("button", { name: /cancel booking/i });
    await user.click(cancelBtn);

    await waitFor(() => {
      expect(bookingsApi.cancelBooking).toHaveBeenCalledWith("bk-1");
    });
    expect(screen.queryByRole("button", { name: /cancel booking/i })).not.toBeInTheDocument();
    expect(screen.getByText(/seats have been released/i)).toBeInTheDocument();
  });
});