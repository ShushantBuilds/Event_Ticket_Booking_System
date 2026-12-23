import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

import { EventCard } from "../components/EventCard";
import { EventsPage } from "../pages/EventsPage";
import { MyBookingsPage } from "../pages/MyBookingsPage";
import * as eventsApi from "../api/events";
import * as bookingsApi from "../api/bookings";
import * as promosApi from "../api/promos";

vi.mock("../api/events");
vi.mock("../api/bookings");
vi.mock("../api/promos");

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

    expect(
      await screen.findByText("Acoustic Sunset Sessions")
    ).toBeInTheDocument();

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

  it("applies a promo code preview and submits the promo code on booking", async () => {
    const user = userEvent.setup();
    const sampleEvent = {
      id: "ev-20",
      event_code: "CONC-20",
      name: "Jazz Rooftop Live",
      venue: "Indore",
      category: "concert",
      date_time: FUTURE_ISO,
      ticket_price: "1000.00",
      seats_available: 10,
    };

    eventsApi.fetchUpcomingEvents.mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [sampleEvent],
    });
    promosApi.previewEventPromo.mockResolvedValue({
      promo_code: "EARLY20",
      description: "20% off",
      discount_type: "percentage",
      discount_value: "20.00",
      subtotal_price: "2000.00",
      discount_amount: "400.00",
      total_price: "1600.00",
    });
    eventsApi.bookEventTickets.mockResolvedValue({
      id: "bk-20",
      tickets: 2,
      pass_code: "EP-7F9A-3C2B",
      subtotal_price: "2000.00",
      discount_amount: "400.00",
      total_price: "1600.00",
      promo_code_snapshot: "EARLY20",
      status: "confirmed",
    });

    render(<EventsPage />);

    expect(await screen.findByText("Jazz Rooftop Live")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /book tickets/i }));

    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByLabelText(/increase tickets/i));
    await user.type(within(dialog).getByLabelText(/promo code/i), "early20");
    await user.click(within(dialog).getByRole("button", { name: /^apply$/i }));

    await waitFor(() => {
      expect(promosApi.previewEventPromo).toHaveBeenCalledWith(
        "ev-20",
        2,
        "EARLY20"
      );
    });
    expect(
      await within(dialog).findByText(/promo \(EARLY20\)/i)
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/total after discount/i)
    ).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole("button", { name: /confirm booking/i })
    );

    expect(
      await within(dialog).findByText(/booking confirmed/i)
    ).toBeInTheDocument();
    expect(eventsApi.bookEventTickets).toHaveBeenCalledWith(
      "ev-20",
      2,
      "EARLY20"
    );
    expect(
      within(dialog).getByText(/promo \(EARLY20\)/i)
    ).toBeInTheDocument();
    expect(within(dialog).getByText("EP-7F9A-3C2B")).toBeInTheDocument();
  });

  it("shows promo error on invalid code and invalidates applied promo if ticket count changes", async () => {
    const user = userEvent.setup();
    const sampleEvent = {
      id: "ev-21",
      event_code: "CONC-21",
      name: "Midnight Comedy Jam",
      venue: "Indore",
      category: "theatre",
      date_time: FUTURE_ISO,
      ticket_price: "500.00",
      seats_available: 10,
    };

    eventsApi.fetchUpcomingEvents.mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [sampleEvent],
    });
    promosApi.previewEventPromo
      .mockRejectedValueOnce({
        response: { data: { detail: "This promo code has expired." } },
      })
      .mockResolvedValueOnce({
        promo_code: "SAVE10",
        description: "10% off",
        discount_type: "percentage",
        discount_value: "10.00",
        subtotal_price: "500.00",
        discount_amount: "50.00",
        total_price: "450.00",
      });
    eventsApi.bookEventTickets.mockResolvedValue({
      id: "bk-21",
      tickets: 2,
      total_price: "1000.00",
      status: "confirmed",
    });

    render(<EventsPage />);

    expect(await screen.findByText("Midnight Comedy Jam")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /book tickets/i }));

    const dialog = screen.getByRole("dialog");
    const promoInput = within(dialog).getByLabelText(/promo code/i);

    // 1. Invalid code shows alert
    await user.type(promoInput, "OLD50");
    await user.click(within(dialog).getByRole("button", { name: /^apply$/i }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      /expired/i
    );

    // 2. Valid code applies
    await user.clear(promoInput);
    await user.type(promoInput, "SAVE10");
    await user.click(within(dialog).getByRole("button", { name: /^apply$/i }));
    expect(
      await within(dialog).findByText(/promo \(SAVE10\)/i)
    ).toBeInTheDocument();

    // 3. Changing ticket count invalidates applied promo so stale discount isn't booked
    await user.click(within(dialog).getByLabelText(/increase tickets/i));
    expect(
      within(dialog).getByText(/ticket count changed/i)
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: /^apply$/i })
    ).toBeInTheDocument();

    // 4. Booking without re-applying sends 2-arg call (no promo)
    await user.click(
      within(dialog).getByRole("button", { name: /confirm booking/i })
    );
    expect(
      await within(dialog).findByText(/booking confirmed/i)
    ).toBeInTheDocument();
    expect(eventsApi.bookEventTickets).toHaveBeenCalledWith("ev-21", 2);
  });
});

describe("MyBookingsPage subtabs and cancellation flow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const baseConfirmedBooking = {
    id: "bk-1",
    tickets: 2,
    total_price: "1600.00",
    booked_at: FUTURE_ISO,
    status: "confirmed",
    can_cancel: true,
    cancellation_blocked_reason: null,
    refund_preview: {
      refund_percentage: "80.00",
      refund_amount: "1280.00",
      cancellation_charge: "320.00",
      policy_label: "Standard cancellation (48h–7 days before event)",
      is_grace_period: false,
    },
    cancelled_at: null,
    refund_percentage: null,
    refund_amount: null,
    cancellation_charge: null,
    refund_status: "none",
    refund_reason: "",
    refund_reference: "",
    refunded_at: null,
    refund_note: "",
    event: {
      id: "ev-1",
      event_code: "CONC-01",
      name: "Indie Night",
      venue: "Indore",
      date_time: FUTURE_ISO,
    },
  };

  it("cancels from Confirmed tab as pending and shows released refund in My Refunds tab", async () => {
    const user = userEvent.setup();
    const pendingRefundBooking = {
      ...baseConfirmedBooking,
      status: "cancelled",
      can_cancel: false,
      refund_preview: null,
      cancelled_at: new Date().toISOString(),
      refund_percentage: "80.00",
      refund_amount: "1280.00",
      cancellation_charge: "320.00",
      refund_status: "pending",
      refund_reason: "Standard cancellation (48h–7 days before event)",
      refund_reference: "",
    };
    const releasedRefundBooking = {
      ...pendingRefundBooking,
      refund_status: "processed",
      refund_reference: "RFND-ADMIN999999",
      refunded_at: new Date().toISOString(),
      refund_note: "Approved by finance",
    };

    bookingsApi.fetchMyBookings.mockImplementation((_page, tab) => {
      if (tab === "confirmed") {
        return Promise.resolve({
          count: 1,
          next: null,
          previous: null,
          results: [baseConfirmedBooking],
        });
      }
      if (tab === "cancelled") {
        return Promise.resolve({
          count: 1,
          next: null,
          previous: null,
          results: [pendingRefundBooking],
        });
      }
      if (tab === "refunds") {
        return Promise.resolve({
          count: 1,
          next: null,
          previous: null,
          results: [releasedRefundBooking],
        });
      }
      return Promise.resolve({
        count: 0,
        next: null,
        previous: null,
        results: [],
      });
    });
    bookingsApi.cancelBooking.mockResolvedValue(pendingRefundBooking);

    render(
      <MemoryRouter>
        <MyBookingsPage />
      </MemoryRouter>
    );

    // 1. Confirmed tab loads by default
    expect(bookingsApi.fetchMyBookings).toHaveBeenCalledWith(1, "confirmed");
    const cancelBtn = await screen.findByRole("button", {
      name: /cancel booking/i,
    });
    await user.click(cancelBtn);

    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByText(
        /standard cancellation \(48h–7 days before event\)/i
      )
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/estimated refund \(80%\)/i)
    ).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole("button", { name: /confirm cancellation/i })
    );

    await waitFor(() => {
      expect(bookingsApi.cancelBooking).toHaveBeenCalledWith("bk-1");
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      /pending admin release/i
    );

    // 2. Switch to Cancelled subtab and verify pending status badge
    await user.click(screen.getByRole("tab", { name: /cancelled/i }));
    await waitFor(() => {
      expect(bookingsApi.fetchMyBookings).toHaveBeenCalledWith(1, "cancelled");
    });
    const cancelledCard = await screen.findByRole("article");
    expect(
      within(cancelledCard).getByText(/^pending admin release$/i)
    ).toBeInTheDocument();

    // 3. Switch to My Refunds subtab and verify admin-released refund
    await user.click(screen.getByRole("tab", { name: /my refunds/i }));
    await waitFor(() => {
      expect(bookingsApi.fetchMyBookings).toHaveBeenCalledWith(1, "refunds");
    });
    expect(await screen.findByText(/RFND-ADMIN999999/i)).toBeInTheDocument();
    expect(screen.getByText(/refund released/i)).toBeInTheDocument();
    expect(screen.getByText(/approved by finance/i)).toBeInTheDocument();
  });

  it("closes modal without cancelling when user clicks Keep Booking", async () => {
    const user = userEvent.setup();

    bookingsApi.fetchMyBookings.mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [baseConfirmedBooking],
    });

    render(
      <MemoryRouter>
        <MyBookingsPage />
      </MemoryRouter>
    );

    await user.click(
      await screen.findByRole("button", { name: /cancel booking/i })
    );
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: /keep booking/i })
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(bookingsApi.cancelBooking).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: /cancel booking/i })
    ).toBeInTheDocument();
  });

  it("hides Cancel button and displays cutoff reason for non-cancellable bookings", async () => {
    const blockedBooking = {
      ...baseConfirmedBooking,
      id: "bk-2",
      can_cancel: false,
      refund_preview: null,
      cancellation_blocked_reason:
        "Cancellations close 2 hours before the event starts.",
    };

    bookingsApi.fetchMyBookings.mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [blockedBooking],
    });

    render(
      <MemoryRouter>
        <MyBookingsPage />
      </MemoryRouter>
    );

    expect(
      await screen.findByText(
        /cancellations close 2 hours before the event starts/i
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /cancel booking/i })
    ).not.toBeInTheDocument();
  });
});