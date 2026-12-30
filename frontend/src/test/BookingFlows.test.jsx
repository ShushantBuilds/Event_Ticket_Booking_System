import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { EventCard } from "../components/EventCard";
import { EventsPage } from "../pages/EventsPage";
import { CartPage } from "../pages/CartPage";
import { CheckoutPage } from "../pages/CheckoutPage";
import { MyBookingsPage } from "../pages/MyBookingsPage";
import { CartProvider } from "../context/CartContext";
import * as eventsApi from "../api/events";
import * as bookingsApi from "../api/bookings";
import * as cartApi from "../api/cart";
import * as razorpayUtils from "../utils/razorpay";

vi.mock("../api/events");
vi.mock("../api/bookings");
vi.mock("../api/cart");
vi.mock("../utils/razorpay");
vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    isAuthenticated: true,
    user: { full_name: "Aarav Mehta", email: "aarav@eventpulse.dev" },
  }),
}));

const FUTURE_ISO = new Date(Date.now() + 86400000 * 5).toISOString();
const PAST_ISO = new Date(Date.now() - 86400000).toISOString();
const HOLD_EXPIRES_ISO = () => new Date(Date.now() + 600000).toISOString();

const EMPTY_CART = {
  items: [],
  item_count: 0,
  total_tickets: 0,
  subtotal_price: "0.00",
  has_unavailable_items: false,
};

function renderWithCart(ui, { initialEntries = ["/"] } = {}) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <CartProvider>{ui}</CartProvider>
    </MemoryRouter>
  );
}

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

describe("EventsPage search and Cart maintenance flow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cartApi.fetchCart.mockResolvedValue(EMPTY_CART);
  });

  it("lists events, searches by name, adds tickets to cart, and adjusts inline quantity", async () => {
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

    const cartWithOne = {
      items: [
        {
          id: "ci-10",
          tickets: 1,
          line_total: "800.00",
          issue: null,
          event: sampleEvent,
        },
      ],
      item_count: 1,
      total_tickets: 1,
      subtotal_price: "800.00",
      has_unavailable_items: false,
    };

    const cartWithTwo = {
      ...cartWithOne,
      items: [{ ...cartWithOne.items[0], tickets: 2, line_total: "1600.00" }],
      total_tickets: 2,
      subtotal_price: "1600.00",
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
    cartApi.addCartItem.mockResolvedValue(cartWithOne);
    cartApi.updateCartItemQty.mockResolvedValue(cartWithTwo);

    renderWithCart(<EventsPage />);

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

    // Add 1 ticket to cart
    await user.click(screen.getByRole("button", { name: /add to cart/i }));
    await waitFor(() => {
      expect(cartApi.addCartItem).toHaveBeenCalledWith("ev-10", 1);
    });
    expect(await screen.findByText("1 in cart")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/1 ticket in your cart/i);

    // Increment inline to 2 tickets
    await user.click(
      screen.getByLabelText(/increase cart quantity for acoustic sunset sessions/i)
    );
    await waitFor(() => {
      expect(cartApi.updateCartItemQty).toHaveBeenCalledWith("ci-10", 2);
    });
    expect(await screen.findByText("2 in cart")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /checkout/i })).toHaveAttribute(
      "href",
      "/checkout"
    );
  });

  it("updates quantities on CartPage and navigates to Checkout", async () => {
    const user = userEvent.setup();
    const sampleEvent = {
      id: "ev-15",
      event_code: "CONC-15",
      name: "Indie Rooftop Live",
      venue: "Mumbai",
      category: "concert",
      date_time: FUTURE_ISO,
      ticket_price: "1000.00",
      seats_available: 12,
    };

    const initialCart = {
      items: [
        {
          id: "ci-15",
          tickets: 1,
          line_total: "1000.00",
          issue: null,
          event: sampleEvent,
        },
      ],
      item_count: 1,
      total_tickets: 1,
      subtotal_price: "1000.00",
      has_unavailable_items: false,
    };
    const updatedCart = {
      ...initialCart,
      items: [{ ...initialCart.items[0], tickets: 2, line_total: "2000.00" }],
      total_tickets: 2,
      subtotal_price: "2000.00",
    };

    cartApi.fetchCart.mockResolvedValue(initialCart);
    cartApi.updateCartItemQty.mockResolvedValue(updatedCart);

    renderWithCart(
      <Routes>
        <Route path="/cart" element={<CartPage />} />
        <Route path="/checkout" element={<div>Checkout Screen</div>} />
      </Routes>,
      { initialEntries: ["/cart"] }
    );

    expect(await screen.findByText("Indie Rooftop Live")).toBeInTheDocument();

    await user.click(
      screen.getByLabelText(/increase quantity for indie rooftop live/i)
    );
    await waitFor(() => {
      expect(cartApi.updateCartItemQty).toHaveBeenCalledWith("ci-15", 2);
    });

    await user.click(
      screen.getByRole("button", { name: /proceed to checkout/i })
    );
    expect(await screen.findByText("Checkout Screen")).toBeInTheDocument();
  });
});

describe("CheckoutPage promo and Razorpay payment flow", () => {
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

  const populatedCart = {
    items: [
      {
        id: "ci-20",
        tickets: 2,
        line_total: "2000.00",
        issue: null,
        event: sampleEvent,
      },
    ],
    item_count: 1,
    total_tickets: 2,
    subtotal_price: "2000.00",
    has_unavailable_items: false,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    razorpayUtils.loadRazorpayCheckout.mockResolvedValue(true);
  });

  afterEach(() => {
    delete window.Razorpay;
  });

  it("applies promo code, launches Razorpay checkout, verifies signature, and shows confirmed receipt", async () => {
    const user = userEvent.setup();
    cartApi.fetchCart
      .mockResolvedValueOnce(populatedCart)
      .mockResolvedValue(EMPTY_CART);

    cartApi.previewCartPromo.mockResolvedValue({
      promo_code: "EARLY20",
      description: "20% off",
      discount_type: "percentage",
      discount_value: "20.00",
      subtotal_price: "2000.00",
      discount_amount: "400.00",
      total_price: "1600.00",
    });

    cartApi.createCheckoutOrder.mockResolvedValue({
      order: {
        id: "ord-20",
        receipt: "RCPT-202601",
        razorpay_order_id: "order_Rzp20",
        subtotal_price: "2000.00",
        discount_amount: "400.00",
        total_price: "1600.00",
        promo_code_snapshot: "EARLY20",
        status: "pending_payment",
        hold_expires_at: HOLD_EXPIRES_ISO(),
      },
      razorpay: {
        key_id: "rzp_test_key",
        order_id: "order_Rzp20",
        amount: 160000,
        currency: "INR",
        name: "EventPulse",
        description: "EventPulse Tickets (RCPT-202601)",
        prefill: { name: "Aarav Mehta", email: "aarav@eventpulse.dev" },
      },
    });

    cartApi.verifyRazorpayPayment.mockResolvedValue({
      id: "ord-20",
      receipt: "RCPT-202601",
      razorpay_payment_id: "pay_Rzp20",
      total_price: "1600.00",
      status: "paid",
      bookings: [
        {
          id: "bk-20",
          tickets: 2,
          pass_code: "EP-7F9A-3C2B",
          total_price: "1600.00",
          status: "confirmed",
          event: sampleEvent,
        },
      ],
    });

    window.Razorpay = class MockRazorpay {
      constructor(options) {
        this.options = options;
      }
      on = vi.fn();
      open = vi.fn(() => {
        this.options.handler({
          razorpay_order_id: "order_Rzp20",
          razorpay_payment_id: "pay_Rzp20",
          razorpay_signature: "sig_valid_20",
        });
      });
    };

    renderWithCart(<CheckoutPage />, { initialEntries: ["/checkout"] });

    expect(await screen.findByText("Jazz Rooftop Live")).toBeInTheDocument();

    // Apply promo code
    await user.type(screen.getByPlaceholderText(/enter promo code/i), "early20");
    await user.click(screen.getByRole("button", { name: /^apply$/i }));

    await waitFor(() => {
      expect(cartApi.previewCartPromo).toHaveBeenCalledWith("EARLY20");
    });
    expect(
      await screen.findByText(/code EARLY20 applied/i)
    ).toBeInTheDocument();

    // Initiate Razorpay payment
    await user.click(
      screen.getByRole("button", { name: /pay .* with razorpay/i })
    );

    await waitFor(() => {
      expect(cartApi.createCheckoutOrder).toHaveBeenCalledWith(
        "EARLY20",
        expect.any(String)
      );
    });
    await waitFor(() => {
      expect(cartApi.verifyRazorpayPayment).toHaveBeenCalledWith("ord-20", {
        razorpay_order_id: "order_Rzp20",
        razorpay_payment_id: "pay_Rzp20",
        razorpay_signature: "sig_valid_20",
      });
    });

    expect(
      await screen.findByText(/payment successful — tickets confirmed/i)
    ).toBeInTheDocument();
    expect(screen.getByText("EP-7F9A-3C2B")).toBeInTheDocument();
    expect(screen.getByText("pay_Rzp20")).toBeInTheDocument();
  });

  it("shows promo error on invalid code and allows removing an applied promo", async () => {
    const user = userEvent.setup();
    cartApi.fetchCart.mockResolvedValue(populatedCart);
    cartApi.previewCartPromo
      .mockRejectedValueOnce({
        response: { data: { detail: "This promo code has expired." } },
      })
      .mockResolvedValueOnce({
        promo_code: "SAVE10",
        description: "10% off",
        discount_type: "percentage",
        discount_value: "10.00",
        subtotal_price: "2000.00",
        discount_amount: "200.00",
        total_price: "1800.00",
      });

    renderWithCart(<CheckoutPage />, { initialEntries: ["/checkout"] });

    expect(await screen.findByText("Jazz Rooftop Live")).toBeInTheDocument();
    const promoInput = screen.getByPlaceholderText(/enter promo code/i);

    await user.type(promoInput, "OLD50");
    await user.click(screen.getByRole("button", { name: /^apply$/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/expired/i);

    await user.clear(promoInput);
    await user.type(promoInput, "SAVE10");
    await user.click(screen.getByRole("button", { name: /^apply$/i }));
    expect(await screen.findByText(/code SAVE10 applied/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^remove$/i }));
    expect(screen.queryByText(/code SAVE10 applied/i)).not.toBeInTheDocument();
  });

  it("keeps seat hold alive when Razorpay popup is dismissed and releases hold on Cancel", async () => {
    const user = userEvent.setup();
    cartApi.fetchCart.mockResolvedValue(populatedCart);

    cartApi.createCheckoutOrder.mockResolvedValue({
      order: {
        id: "ord-30",
        receipt: "RCPT-HOLD30",
        razorpay_order_id: "order_Rzp30",
        subtotal_price: "2000.00",
        discount_amount: "0.00",
        total_price: "2000.00",
        promo_code_snapshot: "",
        status: "pending_payment",
        hold_expires_at: HOLD_EXPIRES_ISO(),
      },
      razorpay: {
        key_id: "rzp_test_key",
        order_id: "order_Rzp30",
        amount: 200000,
        currency: "INR",
        name: "EventPulse",
        description: "EventPulse Tickets (RCPT-HOLD30)",
        prefill: { name: "Aarav Mehta", email: "aarav@eventpulse.dev" },
      },
    });
    cartApi.releaseCheckoutOrder.mockResolvedValue({
      id: "ord-30",
      status: "expired",
    });

    window.Razorpay = class MockRazorpay {
      constructor(options) {
        this.options = options;
      }
      on = vi.fn();
      open = vi.fn(() => {
        this.options.modal.ondismiss();
      });
    };

    renderWithCart(<CheckoutPage />, { initialEntries: ["/checkout"] });

    expect(await screen.findByText("Jazz Rooftop Live")).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: /pay .* with razorpay/i })
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /payment window closed/i
    );
    expect(
      screen.getByRole("button", { name: /resume razorpay payment/i })
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /cancel & release seats/i })
    );

    await waitFor(() => {
      expect(cartApi.releaseCheckoutOrder).toHaveBeenCalledWith("ord-30");
    });
    expect(
      await screen.findByRole("button", { name: /pay .* with razorpay/i })
    ).toBeInTheDocument();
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