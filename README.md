# EventPulse — High-Concurrency Event Ticket Booking System

> A full-stack, test-driven ticket booking and venue operations platform built for the **Incubyte TDD Kata: Event Ticket Booking System**.
> Django REST + PostgreSQL on the back, React + Tailwind on the front, integrated with **Razorpay Checkout & Webhooks** and deployed live — engineered so that **two people can never buy the last seat**.

![Python](https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white)
![Django](https://img.shields.io/badge/Django-5.1-092E20?logo=django&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Tailwind](https://img.shields.io/badge/Tailwind-v4-06B6D4?logo=tailwindcss&logoColor=white)
![Razorpay](https://img.shields.io/badge/Razorpay-Checkout%20%2B%20Webhooks-0C2451?logo=razorpay&logoColor=white)
![Tests](https://img.shields.io/badge/tests-111%20backend%20%2B%2012%20frontend-10B981)

![EventPulse landing page](docs/screenshots/01-landing.png)

---

## Live Deployment

| What | URL |
| :--- | :--- |
| **Web app (Vercel)** | https://event-ticket-booking-system-cyan.vercel.app |
| **Custom domain** | https://eventpulse.shushant.me |
| **REST API (Render)** | https://event-ticket-booking-system-n97f.onrender.com/api |
| **Interactive API docs (Swagger UI)** | https://event-ticket-booking-system-n97f.onrender.com/api/docs |
| **Health check** | https://event-ticket-booking-system-n97f.onrender.com/api/health |

> **Cold-start note:** the API runs on Render's free tier and the database on Neon's free tier, which both sleep when idle.
> The first request after a quiet period can take 30–60 seconds. If the landing page's status dot is grey, wait a moment and refresh.

### Demo accounts & promo codes

The idempotent `seed_data` command creates 14 upcoming events, demo accounts, and active promo codes (re-run with `--refresh-dates` anytime to roll demo event dates forward):

| Role | Email | Password |
| :--- | :--- | :--- |
| Attendee | `aarav@eventpulse.dev` | `UserPass!123` |
| Admin | `admin@eventpulse.dev` | `AdminPass!123` |

* `EARLY20` — 20% off your cart (up to ₹500)
* `FLAT250` — Flat ₹250 off on 2+ tickets
* `FREE100` — 100% complimentary test pass

You can also register your own account. New accounts are always created with the `user` role — the role cannot be set by the client.

---

## Table of Contents

1. [Features](#features)
2. [Screenshots](#screenshots)
3. [Tech Stack](#tech-stack)
4. [Architecture & Concurrency Design](#architecture--concurrency-design)
5. [Data Model](#data-model)
6. [API Reference](#api-reference)
7. [Frontend](#frontend)
8. [Getting Started](#getting-started)
9. [Razorpay Test Mode & Webhook Setup](#razorpay-test-mode--webhook-setup)
10. [Configuration](#configuration)
11. [Testing & Test Report](#testing--test-report)
12. [Development Process (TDD)](#development-process-tdd)
13. [Deployment](#deployment)
14. [Assessment Requirements Checklist](#assessment-requirements-checklist)
15. [Security Notes](#security-notes)
16. [Troubleshooting](#troubleshooting)
17. [Design Trade-offs & v2.0 Roadmap](#design-trade-offs--v20-roadmap)
18. [My AI Usage](#my-ai-usage)
19. [Project Structure](#project-structure)
20. [Prompts Archive](#prompts-archive)

---

## Features

**For attendees**
- **Account lifecycle:** Register, sign in (JWT access/refresh tokens with silent refresh), edit profile name, change password, and sign out with server-side refresh-token revocation (`token_blacklist`).
- **Event discovery & wishlist:** Browse a paginated dashboard of **upcoming** events, search/filter by **name, venue, category, date range and price range**, and bookmark events to a personal **Saved** filter.
- **Persistent server-side cart (`/cart`):** Add tickets across multiple events, adjust quantities inline on event cards or on `/cart`, and carry cart state across reloads. Sold-out and started events are disabled automatically, with "Only N left" urgency badges.
- **Dedicated checkout & 10-minute seat holds (`/checkout`):** Apply promo codes with live discount previews, lock seats across all cart events for 10 minutes, and pay via the official **Razorpay Checkout** popup (UPI, Cards, NetBanking, Wallets).
- **Digital QR E-Tickets & Calendar Export:** Confirmed bookings issue signed `EPQR:` gate passes and one-click RFC 5545 `.ics` calendar downloads.
- **My Bookings & tiered refunds (`/bookings`):** Dedicated **Confirmed / Cancelled / My Refunds** tabs with a 30-minute grace period, time-based refund breakdown previews, and live refund tracking (`RFND-...`).
- **In-app Notification Center:** Live Navbar bell with unread badge for booking confirmations, organizer event cancellations, and admin refund releases.

**For admins & venue operations**
- **Admin Event Studio (`/admin`):** Create, edit, delete (guarded when bookings exist), restock seats, and safely cancel events with automatic 100% attendee refund queueing or instant release.
- **Refund Release Queue (`/admin/refunds`):** Review pending cancellation refunds and release payouts with tracking references and audit notes.
- **Gate Check-In Scanner (`/admin/check-in`):** Verify signed `EPQR:` QR payloads, admit attendees once, and block tampered, cancelled, or duplicate scans.
- **Promo Code Studio (`/admin/promos`):** Create and manage global or event-scoped percentage/fixed promo codes with caps, minimum ticket rules, and per-user/global redemption limits.
- **Analytics, CSV Export & Audit Log (`/admin/analytics`):** Real-time revenue, refund, and occupancy metrics, formula-injection-safe CSV exports, and an immutable admin activity trail (`/api/admin/audit-logs`).
- Admin-only endpoints are enforced on the server (`403` for regular users), not just hidden in the UI.

**Under the hood**
- Seat inventory protected by **PostgreSQL row locks** (`SELECT … FOR UPDATE`) in canonical UUID order to prevent deadlocks during multi-event cart checkout.
- **PostgreSQL-backed Idempotency Keys** (`Idempotency-Key` header) so network retries never create duplicate holds or double charges.
- **Dual-channel Razorpay confirmation:** Immediate HMAC-SHA256 signature verification on `/verify` backed by idempotent HMAC-verified Razorpay webhooks (`payment.captured`, `order.paid`, `payment.failed`) deduplicated via `X-Razorpay-Event-Id`.
- **Price snapshots:** Bookings capture `subtotal_price`, `discount_amount`, and `total_price` at purchase time, so later edits never rewrite history.
- Database-level invariants (check and unique constraints), scoped rate limiting, OpenAPI/Swagger docs, a database health endpoint, and multi-threaded concurrency tests.

---

## Screenshots

### Upcoming events — search, filters, sold-out and low-seat states
![Events dashboard](docs/screenshots/02-events-dashboard.png)

### Booking confirmation — price-locked receipt
![Booking confirmation](docs/screenshots/03-booking-confirmation.png)

### My Bookings — confirmed and cancelled entries with seat release
![My bookings](docs/screenshots/04-my-bookings.png)

### Admin Event Studio — create, edit, delete and add seats
![Admin studio](docs/screenshots/05-admin-studio.png)

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Backend** | Python 3.11, Django 5.1, Django REST Framework 3.15, SimpleJWT (`token_blacklist`), Razorpay Python SDK, `django-filter`, `django-cors-headers`, `drf-spectacular` |
| **Database** | PostgreSQL 16 (Docker locally, Neon in production), `dj-database-url`, `psycopg` 3 |
| **Frontend** | React 19, Vite 8 (route-based `React.lazy` code splitting), Tailwind CSS v4, React Router, Axios, Lucide icons |
| **Testing** | `pytest`, `pytest-django`, `pytest-cov`, `factory-boy` · Vitest, React Testing Library, `user-event`, `jest-dom` |
| **Serving** | Gunicorn + WhiteNoise (API), Vercel (SPA) |
| **Hosting** | Render (API), Neon (PostgreSQL), Vercel (frontend) |

**Design language:** clean and bright — a `#F8F9FA` canvas, crisp white cards with 1px slate borders, deep-ink primary actions, emerald/amber/rose status pills, *Plus Jakarta Sans* for UI text and *JetBrains Mono* for event codes and currency.

---

## Architecture & Concurrency Design

### Layered backend (SOLID)

Views are deliberately thin. Business rules live in dedicated service modules that can be unit-tested without HTTP.

```mermaid
flowchart LR
    Client[React SPA] -->|JSON + JWT + Idempotency-Key| Views
    Razorpay[Razorpay Webhooks] -->|HMAC-SHA256 Raw Body| Views
    subgraph Django
        Views[views.py<br/>thin DRF views] --> Serializers[serializers.py<br/>validation + shaping]
        Views --> Permissions[permissions.py<br/>IsAdminRole]
        Views --> Services[services.py / razorpay_service.py<br/>domain rules + transactions]
        Services --> Models[models.py<br/>schema + constraints]
    end
    Models --> PG[(PostgreSQL)]
```

| Module | Single responsibility |
| :--- | :--- |
| `models.py` | Pure schema, PostgreSQL constraints and indexes |
| `services.py` | Core event CRUD, direct booking, tiered cancellations, safe event cancellation, check-in |
| `razorpay_service.py` | Persistent cart, multi-event deadlock-free holds, Razorpay Orders API, HMAC verify & webhook processing |
| `idempotency.py` | Savepoint-scoped `Idempotency-Key` deduplication and payload-mismatch (`409`) protection |
| `promos.py` / `refunds.py` | Pure Decimal pricing/discount allocation and cancellation policy evaluation |
| `notifications.py` | In-app notification dispatch, wishlist toggling, and admin audit logging |
| `tickets.py` / `analytics.py` | Signed `EPQR:` QR generation/verification, revenue/occupancy aggregation, formula-safe CSV export |
| `serializers.py` / `views.py` | Input validation, JSON shaping, and thin HTTP delegation |

### How overselling & double charges are prevented

1. **Canonical pessimistic row locking.** `create_razorpay_checkout_order`, `book_tickets`, `cancel_booking`, and `add_event_seats` run inside `transaction.atomic()` and lock `Event` rows via `select_for_update()` sorted by UUID before reading `seats_available`. Concurrent requests queue on the row lock without deadlocking.
2. **Database invariants.** `CHECK (seats_available >= 0)` and `CHECK (tickets >= 1)` make invalid states impossible even if application code has a bug.
3. **10-minute seat holds & automatic reclamation.** Unpaid holds expire automatically on the next booking/cart read or via `python manage.py release_expired_holds`, restoring seats and promo redemption slots.
4. **Idempotent checkout & webhooks.** Simultaneous retries with the same `Idempotency-Key` replay the exact cached response. Razorpay webhooks are verified with constant-time HMAC-SHA256 against raw HTTP bytes and deduplicated via `RazorpayWebhookEvent.event_id`.
5. **Proof by test.** Multithreaded `threading.Barrier` + `ThreadPoolExecutor` tests against real PostgreSQL verify zero overselling, single-use cancellations, single gate admissions, promo redemption caps, and idempotent hold retries.

---

## Data Model

Core entities in PostgreSQL (`accounts` and `events`):

| Model | Purpose & Key Invariants |
| :--- | :--- |
| `User` | Custom UUID email-based user (`role`: `user` / `admin`) |
| `Event` | `unique_event_code_ci` (case-insensitive), `seats_available >= 0`, `ticket_price >= 0`, `status` (`active` / `cancelled`) |
| `CartItem` | Persistent server-side cart (`unique_user_event_cart_item`, `tickets >= 1`) |
| `CheckoutOrder` | Multi-event checkout session, 10-min `hold_expires_at`, `razorpay_order_id`, promo snapshot, `status` (`pending_payment` / `paid` / `failed` / `expired`) |
| `Booking` | Individual event reservation linked to `CheckoutOrder`, price/discount snapshots, `pass_code`, check-in timestamp, and refund breakdown |
| `PaymentTransaction` | Payment attempts and captured Razorpay/free transaction records indexed by `gateway_order_id` |
| `PromoCode` | Global or event-scoped percentage/fixed discounts with cap, min tickets, validity window, and redemption counters |
| `IdempotencyRecord` | Stores `(user, key, method, path)` + SHA-256 request hash and cached JSON response |
| `RazorpayWebhookEvent` | Unique `event_id` (`X-Razorpay-Event-Id`) log for strict webhook idempotency |
| `Notification` | User notifications (`booking_confirmed`, `refund_released`, `event_cancelled`, `system`) |
| `SavedEvent` | User event bookmarks (`unique_user_saved_event`) |
| `AuditLog` | Immutable admin action trail (`actor`, `action`, `target_type`, `target_id`, `summary`, `metadata`) |

---

## API Reference

Base URL: `/api` · Auth: `Authorization: Bearer <access_token>` · Interactive docs: **`/api/docs`** (OpenAPI schema at `/api/schema`).

### Auth & Account
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Live PostgreSQL connectivity check (`503` if unreachable) |
| `POST` | `/api/auth/register` | Public | Create a user (`role=user`) and return JWT tokens |
| `POST` | `/api/auth/login` | Public | Authenticate and return JWT tokens |
| `POST` | `/api/auth/refresh` | Public | Exchange a refresh token for a new access token |
| `GET` / `PATCH` | `/api/auth/me` | Authenticated | Get or update current user profile (`full_name`) |
| `POST` | `/api/auth/change-password` | Authenticated | Validate current password and set a new password |
| `POST` | `/api/auth/logout` | Authenticated | Blacklist the refresh token server-side |

### Events, Wishlist & Notifications
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/events` | Authenticated | Paginated list of **upcoming** events, soonest first |
| `GET` | `/api/events/search` | Authenticated | Filter by `name`, `venue`, `category`, `start_date`, `end_date`, `min_price`, `max_price` |
| `GET` | `/api/events/:id` | Authenticated | Event detail |
| `POST` | `/api/events/:id/save` | Authenticated | Toggle event bookmark (wishlist) |
| `GET` | `/api/saved-events` | Authenticated | List caller's bookmarked events |
| `GET` | `/api/notifications` | Authenticated | Latest 30 notifications + `unread_count` |
| `POST` | `/api/notifications/:id/read` | Authenticated | Mark a single notification as read |
| `POST` | `/api/notifications/read-all` | Authenticated | Mark all notifications as read |

### Cart, Razorpay Checkout & Bookings
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` / `DELETE` | `/api/cart` | Authenticated | Fetch or clear the caller's persistent cart |
| `POST` | `/api/cart/items` | Authenticated | Add `{"event_id", "tickets"}` to cart |
| `PATCH` / `DELETE` | `/api/cart/items/:id` | Authenticated | Update quantity (`0` removes) or delete a cart item |
| `POST` | `/api/cart/promo-preview` | Authenticated | Preview a promo code against the current cart |
| `POST` | `/api/checkout/orders` | Authenticated | Atomically hold seats for 10 min & create Razorpay Order (`Idempotency-Key` supported) |
| `GET` | `/api/checkout/orders/:id` | Order owner | Poll checkout order status & child bookings |
| `POST` | `/api/checkout/orders/:id/verify` | Order owner | Verify Razorpay HMAC-SHA256 signature & confirm tickets |
| `POST` | `/api/checkout/orders/:id/release` | Order owner | Release unpaid 10-minute seat hold immediately |
| `POST` | `/api/webhooks/razorpay` | Razorpay HMAC | Public webhook receiver (`payment.captured`, `order.paid`, `payment.failed`) |
| `GET` | `/api/bookings/me?tab=` | Authenticated | Caller's bookings (`confirmed`, `cancelled`, `refunds`) |
| `POST` | `/api/bookings/:id/cancel` | Booking owner | Cancel booking using tiered refund policy & restore seats |

### Admin Operations
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` / `PUT` / `DELETE` | `/api/events` · `/api/events/:id` | **Admin** | Create, update, or delete events |
| `POST` | `/api/events/:id/add-seats` | **Admin** | Atomically restock seats (`{"seats": N}`) |
| `POST` | `/api/events/:id/cancel` | **Admin** | Cancel event & queue/release 100% attendee refunds |
| `GET` | `/api/admin/cancellations` | **Admin** | List cancellations & pending refund queue |
| `POST` | `/api/admin/bookings/:id/release-refund` | **Admin** | Release pending refund with `RFND-...` reference |
| `POST` | `/api/admin/check-in/verify` · `/admit` | **Admin** | Verify signed `EPQR:` pass and admit attendee once |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/admin/promos` · `/api/admin/promos/:id` | **Admin** | Manage promo codes |
| `GET` | `/api/admin/analytics` · `/export-csv` | **Admin** | Revenue/occupancy metrics and formula-safe CSV export |
| `GET` | `/api/admin/audit-logs` | **Admin** | Paginated immutable admin activity log |

**Rate limits** (per minute): anonymous 60 · authenticated 120 · auth endpoints 20 · booking/checkout 30.

---

## Frontend

A React 19 + Vite 8 + Tailwind v4 SPA with **route-based `React.lazy()` code splitting** so attendees never download admin dashboard bundles upfront.

| Route | Access | Page |
| :--- | :--- | :--- |
| `/` | Public / signed-in | Landing page for guests; **Upcoming Events** dashboard once signed in |
| `/login`, `/register` | Public | Auth forms |
| `/cart` | Signed-in | Persistent ticket cart with quantity controls & order summary |
| `/checkout` | Signed-in | Dedicated checkout with promo codes, 10-min hold timer & Razorpay Checkout |
| `/bookings` | Signed-in | Confirmed / Cancelled / My Refunds tabs, QR E-Tickets & `.ics` Calendar download |
| `/account` | Signed-in | Profile name editor & password change |
| `/admin` | Admin only | Admin Event Studio (create, edit, restock, safe cancel) |
| `/admin/refunds` | Admin only | Pending refund review & release queue |
| `/admin/check-in` | Admin only | Signed QR pass verification & gate check-in |
| `/admin/analytics` | Admin only | Revenue/occupancy charts & CSV export |
| `/admin/promos` | Admin only | Promo code CRUD studio |

---

## Getting Started

### Prerequisites
- Python 3.11+
- Node.js 20+
- Docker & Docker Compose (for local PostgreSQL)

### 1. Clone and start PostgreSQL
```bash
git clone https://github.com/<your-username>/<your-repo>.git
cd <your-repo>
docker compose up -d
```
This starts `postgres:16-alpine` as `ticket_booking_db` on port `5432` with a persistent volume.

### 2. Backend
```bash
cd backend
python -m venv .venv

# Windows (PowerShell):  .venv\Scripts\Activate.ps1
# macOS / Linux:         source .venv/bin/activate

pip install -r requirements.txt
pip install razorpay

cp .env.example .env            # Windows: Copy-Item .env.example .env
python manage.py migrate
python manage.py seed_data      # demo users + 14 sample events + 3 promo codes
python manage.py runserver
```
API: http://127.0.0.1:8000 · Swagger: http://127.0.0.1:8000/api/docs

### 3. Frontend
```bash
cd frontend
npm install
cp .env.example .env            # Windows: Copy-Item .env.example .env
npm run dev
```
App: http://localhost:5173

---

## Razorpay Test Mode & Webhook Setup

1. Sign in to the [Razorpay Dashboard](https://dashboard.razorpay.com/) and toggle **Test Mode** ON.
2. Go to **Account & Settings → API Keys → Generate Test Key** and set `RAZORPAY_KEY_ID` (`rzp_test_...`) and `RAZORPAY_KEY_SECRET` in `backend/.env`.
3. For local webhook testing, expose Django with ngrok:
   ```bash
   ngrok http 8000
   ```
   Add the ngrok hostname to `ALLOWED_HOSTS` in `backend/.env` and restart `runserver`.
4. In Razorpay Dashboard (**Test Mode**), go to **Developers → Webhooks → + Add New Webhook**:
   - **Webhook URL (Local):** `https://<your-ngrok-domain>/api/webhooks/razorpay`
   - **Webhook URL (Production):** `https://<your-render-service>.onrender.com/api/webhooks/razorpay`
   - **Secret:** Must match `RAZORPAY_WEBHOOK_SECRET` in `backend/.env`
   - **Active Events:** `payment.captured`, `order.paid`, `payment.failed`
5. During checkout in Test Mode, use UPI ID `success@razorpay` to capture payment or `failure@razorpay` to test decline & retry while keeping the 10-minute seat hold alive.

---

## Configuration

Real `.env` files are git-ignored. Copy the committed `.env.example` templates.

### Backend (`backend/.env`)

| Variable | Example | Notes |
| :--- | :--- | :--- |
| `SECRET_KEY` | `replace-with-strong-random-secret` | Generate with `python -c "import secrets; print(secrets.token_urlsafe(50))"` |
| `DEBUG` | `True` / `False` | **Must** be `False` in production |
| `ALLOWED_HOSTS` | `localhost,127.0.0.1` | Bare hostnames only — no `https://`, no slashes |
| `DATABASE_URL` | `postgres://postgres:postgres_dev_password@localhost:5432/ticket_booking` | Neon URL ends in `?sslmode=require` |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5173` | Comma-separated, full origin, **no trailing slash** |
| `CSRF_TRUSTED_ORIGINS` | `http://localhost:5173` | Comma-separated origins |
| `RAZORPAY_KEY_ID` | `rzp_test_xxxxxxxxxxxxx` | Public Razorpay Key ID (Test or Live) |
| `RAZORPAY_KEY_SECRET` | `your_test_key_secret` | Server-side only — never expose in frontend |
| `RAZORPAY_WEBHOOK_SECRET` | `whsec_eventpulse_local_secret` | Must match the secret configured in Razorpay Webhooks |

### Frontend (`frontend/.env`)

| Variable | Example | Notes |
| :--- | :--- | :--- |
| `VITE_API_BASE_URL` | `http://127.0.0.1:8000/api` | Must end in `/api`, no trailing slash. **Baked in at build time** — redeploy after changing it |

---

## Testing & Test Report

Tests are written **before** the implementation for every feature (see [Development Process](#development-process-tdd)).

```bash
# Backend (run from inside backend/ so pytest.ini is picked up)
cd backend
python -m pytest -v

# Frontend
cd frontend
npm run test
npm run build      # production build check
```

**Latest result: 111/111 backend tests passing against real PostgreSQL and 12/12 frontend tests passing.**

### Suite breakdown

| Suite | File | What it proves |
| :--- | :--- | :--- |
| Auth | `accounts/tests/test_auth.py` | JWT register/login, case-insensitive email uniqueness, weak-password rejection, role-escalation blocked |
| Events CRUD | `events/tests/test_events.py` | Admin-only CRUD, case-insensitive unique codes, upcoming-only ordered listing |
| Search & filters | `events/tests/test_event_search.py` | Name/venue/category/price/date filters, plain-date end-of-day inclusion, inverted range validation |
| Bookings & Refunds | `events/tests/test_bookings.py` | Price snapshots, strict ticket validation, tiered refund policy, 30-min grace period, 2-hour cutoff, admin refund release |
| Safe Event Cancel | `events/tests/test_event_cancellation.py` | Hard-delete guard when bookings exist, bulk 100% attendee refund queueing & auto-release |
| E-Tickets & Check-In | `events/tests/test_etickets.py` | Signed `EPQR:` QR payloads, tampered signature rejection, single-entry gate check-in & concurrency |
| Promo Codes | `events/tests/test_promos.py` | Percentage/fixed discounts, caps, event scoping, expiry, concurrent max-redemption enforcement |
| Holds & Idempotency | `events/tests/test_payments.py` | 10-min holds, expiry reclamation, `Idempotency-Key` replay/409 conflict, concurrent retry deduplication |
| Cart & Razorpay | `events/tests/test_razorpay_cart.py` | Multi-event cart CRUD, promo allocation, Razorpay Order creation, HMAC payment verification, idempotent webhook processing |
| v1.0 Polish | `events/tests/test_v1_polish.py` | Profile edit, password change, JWT `token_blacklist` logout, notifications, wishlist toggle, admin audit logs |
| Concurrency | `events/tests/test_concurrency.py` | Simultaneous bookings never oversell last seats; simultaneous cancellations restore seats once |
| Hardening | `events/tests/test_hardening.py` | Public DB health check, `/auth/me`, OpenAPI/Swagger, `429` booking rate throttling |
| **Frontend UI** | `src/test/BookingFlows.test.jsx` & `LandingPage.test.jsx` | 12 tests covering landing health pill, `EventCard` states, `EventsPage` cart controls, `CartPage`, `CheckoutPage` promo & Razorpay verification, and `MyBookingsPage` refund subtabs |

---

## Development Process (TDD)

The repository was developed in strict **Red → Green → Refactor** cycles, one sprint per feature:

| Sprint | Focus |
| :--- | :--- |
| 0 · Setup | Django backend, PostgreSQL Docker setup, `pytest` config |
| 1 · Auth | JWT register/login, case-insensitive emails, role protection |
| 2 · Events CRUD | Protected Event CRUD & `IsAdminRole` |
| 3 · Search | `GET /api/events/search` with `django-filter` & shared `conftest.py` fixtures |
| 4 · Bookings | Atomic row-locked bookings, seat additions, cancellations, concurrency tests |
| 5 · Hardening | Rate throttling, DB health check, OpenAPI docs, `/api/auth/me` |
| 6 · Frontend | React + Tailwind SPA, silent JWT refresh, dashboard, bookings, admin studio |
| 7 · Operations | Tiered refunds, admin refund queue, safe event cancellation, QR e-tickets, gate check-in, promos, analytics/CSV |
| 8 · Real-World Checkout | Persistent server-side cart, dedicated checkout page, 10-min holds, Razorpay Checkout & HMAC webhooks, route code splitting |
| 9 · v1.0 Polish | In-app notifications, saved events wishlist, `.ics` calendar export, account lifecycle & JWT blacklist logout, admin audit logs |

**Conventions:** [Conventional Commits](https://www.conventionalcommits.org/) (`test`, `feat`, `refactor`, `fix`, `chore`, `docs`) with AI co-author trailers on assisted commits.

---

## Deployment

**Stack:** Neon (PostgreSQL) → Render (Django API) → Vercel (React SPA).

### 1. Database — Neon
Create a project and copy the connection string (must end with `?sslmode=require`).

### 2. API — Render Web Service

| Setting | Value |
| :--- | :--- |
| Root directory | `backend` |
| Runtime | Python 3 (`PYTHON_VERSION=3.11.11`) |
| Build command | `pip install -r requirements.txt && python manage.py collectstatic --no-input && python manage.py migrate && python manage.py seed_data` |
| Start command | `gunicorn config.wsgi:application --workers 2 --threads 4 --timeout 60` |

Environment variables: `SECRET_KEY`, `DEBUG=False`, `DATABASE_URL`, `ALLOWED_HOSTS=<service>.onrender.com`, `CORS_ALLOWED_ORIGINS=<every frontend origin, comma-separated>`, `CSRF_TRUSTED_ORIGINS=https://<service>.onrender.com,<frontend origins>`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`.

### 3. Frontend — Vercel

| Setting | Value |
| :--- | :--- |
| Root directory | `frontend` |
| Framework preset | Vite |
| Env var | `VITE_API_BASE_URL=https://<service>.onrender.com/api` (plain config variable, not a secret) |

`frontend/vercel.json` rewrites every path to `index.html`, so refreshing `/cart`, `/checkout`, `/bookings`, or `/admin/*` never 404s.

---

## Assessment Requirements Checklist

| Requirement | Status | Where |
| :--- | :---: | :--- |
| Auth: register + login with JWT | ✅ | `accounts/` · `/api/auth/*` |
| Protected event routes & Admin RBAC | ✅ | JWT default permission + `IsAdminRole` |
| `POST /api/events`, `PUT`, `DELETE` (admin) | ✅ | `EventListCreateView`, `EventDetailView` |
| `GET /api/events` (upcoming only) & `/api/events/search` | ✅ | `list_upcoming_events`, `events/filters.py` |
| `POST /api/events/:id/book` & `/add-seats` | ✅ | Row-locked `book_tickets`, `add_event_seats` |
| `GET /api/bookings/me` & `POST /api/bookings/:id/cancel` | ✅ | `MyBookingsListView`, tiered `cancel_booking` |
| Persistent Cart, Checkout & Razorpay Webhooks | ✅ | `CartView`, `CheckoutOrder*View`, `RazorpayWebhookView` |
| SPA with React + Tailwind + Code Splitting | ✅ | `frontend/` (`React.lazy` in `App.jsx`) |
| TDD with visible Red-Green-Refactor history | ✅ | See [Development Process](#development-process-tdd) |
| Clean code / SOLID & AI co-author trailers | ✅ | Layered services + commit trailers |
| README with setup, screenshots, **My AI Usage**, Test Report | ✅ | This file |
| `prompts/` folder with unedited AI chat history | ✅ | [Prompts Archive](#prompts-archive) |
| Live deployment | ✅ | [Live Deployment](#live-deployment) |

---

## Security Notes

- **Secrets stay out of Git.** `.env` is git-ignored; only `.env.example` templates are committed.
- **Roles are server-authoritative.** Registration ignores any client-supplied `role`, and admin endpoints return `403` for regular users.
- **Server-side JWT logout.** Signing out blacklists the refresh token via `rest_framework_simplejwt.token_blacklist`.
- **Webhook & QR integrity.** Razorpay webhooks are verified with constant-time `hmac.compare_digest` against raw HTTP bytes; gate passes are cryptographically signed (`EPQR:`).
- **CSV formula injection protection.** Admin CSV exports neutralize cells beginning with `=`, `+`, `-`, or `@`.
- **CORS & Production hardening.** `CORS_ALLOW_HEADERS` explicitly whitelists `idempotency-key`; when `DEBUG=False`, secure cookies and `SECURE_PROXY_SSL_HEADER` are enabled.

---

## Troubleshooting

| Symptom | Cause | Fix |
| :--- | :--- | :--- |
| `pytest` → `ImproperlyConfigured: Requested setting REST_FRAMEWORK` | `pytest` was run from repo root instead of `backend/` | `cd backend` first |
| Browser **CORS error** on checkout (`Idempotency-Key`) | `idempotency-key` not whitelisted in `CORS_ALLOW_HEADERS` | Whitelist `idempotency-key` in `settings.py` (already included) and restart server |
| Browser **CORS error** on custom domain | Exact origin missing from `CORS_ALLOWED_ORIGINS` | Add origin (scheme + host, no trailing slash) and redeploy API |
| Render build fails with `corsheaders.E014` | Origin in `CORS_ALLOWED_ORIGINS` ends in `/` | Remove the trailing slash |
| API returns HTML **`Bad Request (400)`** | `ALLOWED_HOSTS` doesn't match Render or ngrok hostname | Set bare hostnames only (no `https://`) |
| Demo events disappeared from catalog | Past events are filtered out of upcoming listings | Run `python manage.py seed_data --refresh-dates` |
| First request is very slow | Render/Neon free tiers wake from sleep | Wait ~30–60 s; `conn_health_checks` prevents stale-connection `500`s |

---

## Design Trade-offs & v2.0 Roadmap

**Deliberate v1.0 trade-offs**
- **Search at scale:** Name/venue search uses `ILIKE '%…%'` (add `pg_trgm` GIN indexes for very large catalogs).
- **Rate-limit cache:** Uses Django's default per-worker cache; switch to Redis for strict cross-worker limits.
- **Token storage:** JWTs live in `localStorage` for SPA simplicity (`httpOnly` cookies would reduce XSS exposure at the cost of CSRF handling).

**Planned v2.0 upgrades**
- **Multi-Tier Pricing & Interactive Seat Maps:** `TicketTier` (VIP / Early Bird / General) and per-seat locking with `select_for_update(skip_locked=True)` + interactive SVG venue maps.
- **Real Razorpay Refunds API & Partial Cancellations:** Trigger `client.payment.refund()` from `release_booking_refund()`, reconcile `refund.processed` webhooks, and allow cancelling a subset of tickets.
- **Celery + Redis Workers:** Scheduled `release_expired_holds`, async PDF e-tickets, and transactional emails (Resend / SendGrid / SES).
- **Live Updates (SSE / Django Channels):** Real-time seat counters during flash sales and push notifications.
- **FIFO Waitlists & Peer-to-Peer Ticket Transfers:** Automated 15-minute claim links when seats free up, plus ownership transfers with `pass_code` rotation.
- **Multi-Tenant Organizer Portal & Offline Gate PWA:** Scoped organizer accounts with Razorpay Route splits and IndexedDB offline check-in sync.

---

## My AI Usage

I used AI assistants throughout this project, and I want to be explicit about where they helped, where I had to step in, and where they were wrong.

### Tools

| Tool | Role |
| :--- | :--- |
| **Google Gemini** | Primary pair-programming partner: architecture and concurrency design, sprint plan, Red/Green/Refactor test and implementation drafts for the backend, React frontend, Razorpay cart/webhook checkout, and deployment walkthrough |
| **Claude (Anthropic)** | Secondary assistant: diagnosing deployment and CORS errors, recovering from an accidentally committed `.env`, networking the dev servers across devices, and redesigning the landing page |

### How I worked with them

I drove the project **sprint by sprint**. For each sprint the loop was:

1. Ask the AI for the **failing tests first** (Red), run them myself and confirm they fail for the right reason, and commit.
2. Ask for the **minimal implementation** (Green), run the suite locally against real PostgreSQL, and commit.
3. **Refactor** once the suite was green (for example, extracting shared fixtures into `conftest.py` and adding route-based code splitting in `App.jsx`).

When something failed I pasted the **exact traceback or log** back into the assistant rather than asking it to guess.

### Where I had to intervene — and where the AI was wrong or incomplete

1. **Date-handling bug caught by tests:** The initial search filter parsed `YYYY-MM-DD` with `parse_datetime()` before `parse_date()`, excluding the final day. Failing test output and coverage lines pinpointed the fix.
2. **Multi-event `PaymentTransaction` collision & idempotency masking:** Checking out 2 events in one Razorpay order hit a `unique=True` constraint on `gateway_order_id`, and `execute_idempotent` masked it as `IdempotencyRecord.DoesNotExist`. Scoping `IntegrityError` to an inner savepoint and indexing `gateway_order_id` resolved both.
3. **CORS preflight for `Idempotency-Key`:** Both `pytest` and `vitest` passed, but browser DevTools revealed `OPTIONS` preflight rejection until `idempotency-key` was added to `CORS_ALLOW_HEADERS`.
4. **Hard-coded demo credentials & leaked `.env`:** Removed literal admin demo buttons from the login UI, and purged an accidentally committed `backend/.env` from Git history with `git filter-repo` before rotating all secrets.
5. **Deployment & UX fixes:** Debugged `ALLOWED_HOSTS`, `VITE_API_BASE_URL` `/api` suffix, trailing-slash `corsheaders.E014`, custom domain CORS, and post-logout redirect to the landing page.

### Attribution

Commits that contain AI-assisted work carry a trailer in the required format, after two blank lines:

```text
Co-authored-by: Gemini <gemini@users.noreply.github.com>
Co-authored-by: Claude <claude@users.noreply.github.com>
```

The complete, unedited conversations are in [`prompts/`](#prompts-archive).

---

## Project Structure

```
.
├── backend/
│   ├── config/                 settings.py, urls.py, views.py (health), wsgi.py
│   ├── accounts/               custom User model, JWT services, profile/password/logout views, tests/
│   ├── events/
│   │   ├── models.py           Event, CartItem, CheckoutOrder, Booking, PaymentTransaction,
│   │   │                       PromoCode, IdempotencyRecord, RazorpayWebhookEvent,
│   │   │                       Notification, SavedEvent, AuditLog
│   │   ├── services.py         row-locked bookings, cancellations, refunds, check-in
│   │   ├── razorpay_service.py cart CRUD, multi-event holds, Razorpay Orders & webhooks
│   │   ├── idempotency.py      savepoint-scoped Idempotency-Key handler
│   │   ├── promos.py, refunds.py, notifications.py, tickets.py, analytics.py
│   │   ├── serializers.py, views.py, urls.py, filters.py, permissions.py, throttles.py
│   │   ├── management/commands/seed_data.py, release_expired_holds.py
│   │   └── tests/              111 backend tests across 12 test modules
│   ├── requirements.txt
│   ├── pytest.ini
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── api/                client.js, events.js, bookings.js, cart.js, payments.js, extras.js
│   │   ├── context/            AuthContext.jsx, CartContext.jsx
│   │   ├── components/         Navbar, NotificationBell, ProtectedRoute, EventCard,
│   │   │                       ETicketModal, AdminEventModal
│   │   ├── pages/              LandingPage, AuthPage, EventsPage, CartPage, CheckoutPage,
│   │   │                       MyBookingsPage, AccountPage, AdminPage, AdminRefundsPage,
│   │   │                       AdminCheckInPage, AdminAnalyticsPage, AdminPromosPage
│   │   ├── utils/              formatters.js, razorpay.js, calendar.js
│   │   └── test/               BookingFlows.test.jsx, LandingPage.test.jsx
│   ├── vercel.json
│   └── .env.example
├── docs/
│   ├── screenshots/            README screenshots
│   └── test-reports/           pytest & Vitest reports
├── prompts/                    unedited AI chat history
├── docker-compose.yml          local PostgreSQL 16
└── README.md
```

---

## Prompts Archive

The `prompts/` folder at the repository root holds the **unedited** AI conversations for this assessment — not summarised, rewritten or converted. Only credentials and personal identifiers were redacted where they appeared.

```
prompts/
├── gemini-chat-history.pdf      # full Gemini conversation
└── claude-chat-history.*        # Claude conversation (debugging, .env cleanup, landing page)
```

---

<sub>Built for the Incubyte TDD Kata — Event Ticket Booking System · December 2026</sub>