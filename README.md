# EventPulse — High-Concurrency Event Ticket Booking System

> A full-stack, test-driven ticket booking platform built for the **Incubyte TDD Kata: Event Ticket Booking System**.
> Django REST + PostgreSQL on the back, React + Tailwind on the front, deployed live — engineered so that **two people can never buy the last seat**.

![Python](https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white)
![Django](https://img.shields.io/badge/Django-5.1-092E20?logo=django&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Tailwind](https://img.shields.io/badge/Tailwind-v4-06B6D4?logo=tailwindcss&logoColor=white)
![Tests](https://img.shields.io/badge/tests-60%20backend%20%2B%206%20frontend-10B981)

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

### Demo accounts

The idempotent `seed_data` command creates these accounts (override with the `SEED_*` environment variables):

| Role | Email | Password |
| :--- | :--- | :--- |
| Attendee | `demo@eventpulse.dev` | `DemoPass!123` |
| Admin | `admin@eventpulse.dev` | `AdminPass!123` |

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
9. [Configuration](#configuration)
10. [Testing & Test Report](#testing--test-report)
11. [Development Process (TDD)](#development-process-tdd)
12. [Deployment](#deployment)
13. [Assessment Requirements Checklist](#assessment-requirements-checklist)
14. [Security Notes](#security-notes)
15. [Troubleshooting](#troubleshooting)
16. [Design Trade-offs & Future Work](#design-trade-offs--future-work)
17. [My AI Usage](#my-ai-usage)
18. [Project Structure](#project-structure)
19. [Prompts Archive](#prompts-archive)

---

## Features

**For attendees**
- Register and sign in with email + password (JWT access/refresh tokens, silent token refresh).
- Browse a paginated dashboard of **upcoming** events with live seat availability.
- Search and filter by **name, venue, category, date range and price range**.
- Book tickets through a modal with a live total. The **Book button is disabled** when an event is sold out or has already started, and the UI shows "Only N left" urgency badges.
- **My Bookings** page with price-locked receipts and a **Cancel** button that appears only when cancellation is allowed.

**For admins**
- **Admin Event Studio**: create, edit and delete events, and add seats to an existing event.
- Admin-only endpoints are enforced on the server (`403` for regular users), not just hidden in the UI.

**Under the hood**
- Seat inventory protected by **PostgreSQL row locks** (`SELECT … FOR UPDATE`) inside atomic transactions.
- **Price snapshots**: a booking stores `total_price` at purchase time, so later price edits never rewrite history.
- Database-level invariants (check and unique constraints), not just application checks.
- Rate limiting, OpenAPI/Swagger docs, a database health endpoint and an idempotent seed command.
- Multi-threaded race-condition tests that prove there is no overselling and no double refunds.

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
| **Backend** | Python 3.11, Django 5.1, Django REST Framework 3.15, SimpleJWT, `django-filter`, `django-cors-headers`, `drf-spectacular` |
| **Database** | PostgreSQL 16 (Docker locally, Neon in production), `dj-database-url`, `psycopg` 3 |
| **Frontend** | React 19, Vite, Tailwind CSS v4, React Router, Axios, Lucide icons |
| **Testing** | `pytest`, `pytest-django`, `pytest-cov`, `factory-boy` · Vitest, React Testing Library, `user-event`, `jest-dom` |
| **Serving** | Gunicorn + WhiteNoise (API), Vercel (SPA) |
| **Hosting** | Render (API), Neon (PostgreSQL), Vercel (frontend) |

**Design language:** clean and bright — a `#F8F9FA` canvas, crisp white cards with 1px slate borders, deep-ink primary actions, emerald/amber/rose status pills, *Plus Jakarta Sans* for UI text and *JetBrains Mono* for event codes and currency. No dark mode, no purple gradients.

---

## Architecture & Concurrency Design

### Layered backend (SOLID)

Views are deliberately thin. Business rules live in a service layer that can be unit-tested without HTTP.

```mermaid
flowchart LR
    Client[React SPA] -->|JSON + JWT| Views
    subgraph Django
        Views[views.py<br/>thin DRF views] --> Serializers[serializers.py<br/>validation + shaping]
        Views --> Permissions[permissions.py<br/>IsAdminRole]
        Views --> Services[services.py<br/>domain rules + transactions]
        Services --> Models[models.py<br/>schema + constraints]
    end
    Models --> PG[(PostgreSQL)]
```

| Module | Single responsibility |
| :--- | :--- |
| `models.py` | Pure schema, PostgreSQL constraints and indexes |
| `services.py` | Domain rules, atomic transactions, row locking |
| `serializers.py` | Input validation and JSON shaping |
| `views.py` | HTTP in/out only — delegates to services |
| `permissions.py` | Explicit `IsAdminRole` permission |
| `filters.py` | `django-filter` search `FilterSet` with flexible date parsing and range validation |
| `throttles.py` | Settings-driven scoped rate limiting |

### How overselling is prevented

A ticket system's classic failure mode is a race condition: two users read `seats_available = 1` at the same time and both succeed. EventPulse closes that gap at several levels:

1. **Pessimistic row locking.** `book_tickets`, `cancel_booking` and `add_event_seats` run inside `transaction.atomic()` and acquire `Event.objects.select_for_update()` *before* reading `seats_available`. Concurrent requests queue on the row lock and are evaluated one at a time against the true remaining count.
2. **Database invariants.** `CHECK (seats_available >= 0)` means an invalid state is impossible even if application code has a bug.
3. **Single-use cancellation.** The booking row is also locked during cancellation, so five simultaneous cancel clicks refund seats exactly once.
4. **Proof by test.** `test_concurrency.py` uses `threading.Barrier` + `ThreadPoolExecutor` against real PostgreSQL so all threads hit the endpoint at the same instant.

```mermaid
sequenceDiagram
    participant C as React client
    participant V as EventBookView
    participant S as services.book_tickets
    participant DB as PostgreSQL
    C->>V: POST /api/events/:id/book (tickets: 2)
    V->>V: validate strict positive integer
    V->>S: book_tickets(user, event_id, tickets)
    S->>DB: BEGIN
    S->>DB: SELECT event FOR UPDATE
    Note over S,DB: concurrent bookings queue on this row lock
    S->>S: event started? enough seats?
    S->>DB: UPDATE seats_available = seats_available - tickets
    S->>DB: INSERT booking (total_price = price x tickets)
    S->>DB: COMMIT
    S-->>C: 201 Created + booking receipt
```

### Other engineering decisions

- **`DecimalField` everywhere** for money — never floats.
- **Strict ticket validation.** A custom `StrictPositiveIntegerField` rejects booleans (`true`), floats (`2.5`), strings, `null`, zero and negatives with a `400` — without touching inventory.
- **Slash-less URLs** (`APPEND_SLASH = False`), exactly matching the assessment's endpoint paths so a `POST` never hits a Django redirect.
- **No N+1 queries.** `GET /api/bookings/me` uses `select_related("event")`.
- **Case-insensitive unique event codes**, enforced by a `UniqueConstraint(Lower("event_code"))`, with race-safe `IntegrityError` → `400` translation.
- **Serverless-friendly DB config.** `conn_max_age=60` and `conn_health_checks=True` so connections dropped by Neon's scale-to-zero are discarded instead of causing `500`s.

---

## Data Model

```mermaid
erDiagram
    USER ||--o{ BOOKING : places
    EVENT ||--o{ BOOKING : receives
    USER {
        uuid id PK
        string email UK
        string full_name
        string role "user or admin"
        bool is_active
        datetime date_joined
    }
    EVENT {
        uuid id PK
        string event_code UK "case-insensitive"
        string name
        string venue
        string category
        datetime date_time
        decimal ticket_price "CHECK >= 0"
        int seats_available "CHECK >= 0"
    }
    BOOKING {
        uuid id PK
        uuid user_id FK
        uuid event_id FK
        int tickets "CHECK >= 1"
        decimal total_price "price snapshot"
        datetime booked_at
        string status "confirmed or cancelled"
    }
```

**Constraints**

| Table | Constraint | Purpose |
| :--- | :--- | :--- |
| `Event` | `unique_event_code_ci` — unique on `Lower(event_code)` | Event codes are unique regardless of case |
| `Event` | `event_seats_non_negative` | Seats can never go below zero |
| `Event` | `event_price_non_negative` | No negative prices |
| `Booking` | `booking_tickets_at_least_one` | At least one ticket per booking |
| `Booking` | `booking_total_price_non_negative` | No negative totals |

**Indexes**

| Index | Columns | Supports |
| :--- | :--- | :--- |
| `idx_event_date_time` | `date_time` | Upcoming listing and date-range filters |
| `idx_event_cat_date` | `category, date_time` | Category filter ordered by date |
| `idx_event_price` | `ticket_price` | Price-range filter |
| `idx_event_venue` | `venue` | Exact/prefix venue lookups |
| `idx_booking_user_date` | `user, -booked_at` | "My Bookings" ordered newest first |
| `idx_booking_event_status` | `event, status` | Per-event booking lookups |

**Business rules enforced**
- Event codes are unique (case-insensitive) and normalised to uppercase; categories are normalised to lowercase.
- `tickets` must be a whole number ≥ 1 and ≤ `seats_available`.
- Events that have already started cannot be booked.
- `total_price = ticket_price × tickets`, captured at booking time.
- Cancellation: booking owner only (`403` otherwise), only while the booking is `confirmed` (`400` if already cancelled), only before the event starts (`400` after), and it atomically returns the seats.

---

## API Reference

Base URL: `/api` · Auth: `Authorization: Bearer <access_token>` · Interactive docs: **`/api/docs`** (OpenAPI schema at `/api/schema`).

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Live PostgreSQL connectivity check (`503` if the DB is unreachable) |
| `GET` | `/api/docs` | Public | Swagger UI |
| `POST` | `/api/auth/register` | Public | Create a user and return JWT tokens |
| `POST` | `/api/auth/login` | Public | Authenticate and return JWT tokens |
| `POST` | `/api/auth/refresh` | Public | Exchange a refresh token for a new access token |
| `GET` | `/api/auth/me` | Authenticated | Current user profile |
| `GET` | `/api/events` | Authenticated | Paginated list of **upcoming** events, soonest first |
| `GET` | `/api/events/search` | Authenticated | Filter upcoming events (see below) |
| `GET` | `/api/events/:id` | Authenticated | Event detail |
| `POST` | `/api/events` | **Admin** | Create an event (unique `event_code`) |
| `PUT` | `/api/events/:id` | **Admin** | Update an event |
| `DELETE` | `/api/events/:id` | **Admin** | Delete an event |
| `POST` | `/api/events/:id/book` | Authenticated | Atomically book `{"tickets": N}` |
| `POST` | `/api/events/:id/add-seats` | **Admin** | Atomically add `{"seats": N}` |
| `GET` | `/api/bookings/me` | Authenticated | The caller's own bookings, newest first |
| `POST` | `/api/bookings/:id/cancel` | Booking owner | Cancel a confirmed, pre-event booking and return seats |

**Search query parameters** for `GET /api/events/search` (all optional, combinable):

| Param | Match |
| :--- | :--- |
| `name` | Case-insensitive substring |
| `venue` | Case-insensitive substring |
| `category` | Case-insensitive exact (`concert`, `conference`, `sports`, `theatre`) |
| `start_date`, `end_date` | ISO-8601 datetime **or** plain `YYYY-MM-DD`. A plain `end_date` includes the whole day |
| `min_price`, `max_price` | Inclusive decimal range |

Inverted ranges (`min_price > max_price`, `start_date > end_date`) and malformed values return `400` with a per-field message. Results are paginated: `?page=2&page_size=20` (max 100).

### Example requests

**Register**
```http
POST /api/auth/register
Content-Type: application/json

{ "full_name": "Priya Sharma", "email": "priya.sharma@example.com", "password": "StrongPassword!123" }
```
```json
{
  "user":   { "id": "…", "email": "priya.sharma@example.com", "full_name": "Priya Sharma", "role": "user" },
  "tokens": { "access": "…", "refresh": "…" }
}
```
Emails are normalised to lowercase and de-duplicated case-insensitively. A client-supplied `"role": "admin"` is ignored.

**Book tickets**
```http
POST /api/events/3f1c…/book
Authorization: Bearer <access>

{ "tickets": 3 }
```
```json
{
  "id": "…",
  "user": "…",
  "event": { "id": "…", "event_code": "BOOK-2027-01", "name": "Coldplay Live India", "venue": "DY Patil Stadium",
             "category": "concert", "date_time": "…", "ticket_price": "2500.50" },
  "tickets": 3,
  "total_price": "7501.50",
  "booked_at": "…",
  "status": "confirmed",
  "can_cancel": true
}
```

### Status codes

| Code | Meaning |
| :--- | :--- |
| `200` / `201` / `204` | Success / created / deleted |
| `400` | Validation failure (bad ticket count, not enough seats, event started, duplicate code, bad filters, double cancel) |
| `401` | Missing, invalid or expired token |
| `403` | Authenticated but not allowed (non-admin writing events, cancelling someone else's booking) |
| `404` | Event or booking not found |
| `429` | Rate limit exceeded |
| `503` | Database unreachable (health endpoint) |

Errors use DRF's standard shapes — field errors such as `{"tickets": ["Only 2 seat(s) available for this event."]}` or `{"detail": "…"}` — which the frontend flattens into a readable message.

**Rate limits** (per minute): anonymous 60 · authenticated 120 · auth endpoints 20 · booking/cancel 30.

---

## Frontend

A single-page app built with React, Vite and Tailwind v4.

| Route | Access | Page |
| :--- | :--- | :--- |
| `/` | Public / signed-in | Landing page for guests; **Upcoming Events** dashboard once signed in |
| `/login`, `/register` | Public | Auth forms |
| `/bookings` | Signed-in | My Bookings with Cancel |
| `/admin` | Admin only | Admin Event Studio |

**Notable behaviour**
- **Silent JWT refresh.** An Axios interceptor catches a `401`, refreshes once (a single in-flight refresh is shared by concurrent requests), replays the original request, and dispatches `auth:expired` if the refresh token is also dead.
- **Route guards.** `ProtectedRoute` supports `requireAdmin`. A manual sign-out lands on the public landing page rather than bouncing through `/login`.
- **Disabled states.** The Book button reads *Sold Out* or *Event Started* and is disabled accordingly; seat badges flip to "Only N left" at 15 seats or fewer.
- **Live landing status.** The landing page pings `/api/health` and shows a status dot for the booking engine.
- **Consistent formatting.** `Intl.NumberFormat("en-IN")` for ₹ amounts and `Intl.DateTimeFormat` for event times.
- **Accessible modals** (`role="dialog"`, `aria-modal`, labelled controls) and loading skeletons / empty states.

```
frontend/src/
├── api/            client.js (Axios + interceptors), events.js, bookings.js
├── context/        AuthContext.jsx
├── components/     Navbar, ProtectedRoute, EventCard, BookingModal, AdminEventModal
├── pages/          LandingPage, AuthPage, EventsPage, MyBookingsPage, AdminPage
├── utils/          formatters.js
├── test/           setup.js, BookingFlows.test.jsx, LandingPage.test.jsx
├── App.jsx
└── main.jsx
```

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

cp .env.example .env            # Windows: Copy-Item .env.example .env
python manage.py migrate
python manage.py seed_data      # demo users + 8 sample events
python manage.py runserver
```
API: http://127.0.0.1:8000 · Swagger: http://127.0.0.1:8000/api/docs

`seed_data` is idempotent and includes a **sold-out** event and a **low-seat** event so the disabled-button and urgency states are visible straight away.

### 3. Frontend
```bash
cd frontend
npm install
cp .env.example .env            # Windows: Copy-Item .env.example .env
npm run dev
```
App: http://localhost:5173

### Using the app from other devices on the same Wi-Fi
1. Find your machine's LAN IP (e.g. `192.168.1.20`).
2. Backend: `python manage.py runserver 0.0.0.0:8000`, and set `ALLOWED_HOSTS=localhost,127.0.0.1,192.168.1.20` and `CORS_ALLOWED_ORIGINS=http://localhost:5173,http://192.168.1.20:5173` in `backend/.env`.
3. Frontend: set `VITE_API_BASE_URL=http://192.168.1.20:8000/api` in `frontend/.env`, then `npm run dev -- --host`.
4. Allow ports `5173` and `8000` through your firewall, then open `http://192.168.1.20:5173` on the other device.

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
| `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` | — | Optional overrides for the seeded admin |
| `SEED_USER_EMAIL` / `SEED_USER_PASSWORD` | — | Optional overrides for the seeded attendee |

### Frontend (`frontend/.env`)

| Variable | Example | Notes |
| :--- | :--- | :--- |
| `VITE_API_BASE_URL` | `http://127.0.0.1:8000/api` | Must end in `/api`, no trailing slash. **Baked in at build time** — redeploy after changing it. It is public; never put secrets in `VITE_*` variables |

---

## Testing & Test Report

Tests are written **before** the implementation for every feature (see [Development Process](#development-process-tdd)).

```bash
# Backend (run from inside backend/ so pytest.ini is picked up)
cd backend
python -m pytest -v

# Frontend
cd frontend
npm test
npm run build      # production build check
```

Coverage for `accounts` and `events` is collected on every backend run (`--cov=accounts --cov=events --cov-report=term-missing`, configured in `pytest.ini`).

**Latest result: 60/60 backend tests passing (98% coverage) and 6/6 frontend tests passing.** Raw reports (plain text + JUnit XML for both suites) are committed in [`docs/test-reports/`](docs/test-reports/).

### Suite breakdown

| Suite | File | Tests | What it proves |
| :--- | :--- | :---: | :--- |
| Auth | `accounts/tests/test_auth.py` | 7 | JWT register/login, case-insensitive email uniqueness, weak-password rejection, **role-escalation blocked**, wrong/unknown credentials → `401` |
| Events CRUD | `events/tests/test_events.py` | 11 | Admin-only create/update/delete, duplicate codes (case-insensitive), negative price/seats, upcoming-only ordered listing, `401`/`403`/`404` paths |
| Search & filters | `events/tests/test_event_search.py` | 11 | Name/venue/category/price/date filters, plain-date end-of-day inclusion, combined filters, inverted/invalid ranges → `400` |
| Bookings | `events/tests/test_bookings.py` | 24 | Seat decrement + **price snapshot**, invalid ticket payloads (parametrised: `0, -2, 2.5, "abc", true, false, null`), over-booking, past events, admin add-seats, `my bookings` isolation, owner-only / single / pre-event cancellation with seat restore |
| Concurrency | `events/tests/test_concurrency.py` | 2 | 10 simultaneous bookings for 3 seats → exactly **3 × `201`, 7 × `400`, 0 seats left**. 5 simultaneous cancels of one booking → exactly **1 × `200`**, seats restored once |
| Hardening | `events/tests/test_hardening.py` | 5 | Public DB health check, `/auth/me`, public OpenAPI/Swagger, `429` throttling on booking |
| **Backend total** | | **60** | |
| Frontend UI | `src/test/BookingFlows.test.jsx` | 5 | Book button disabled when sold out / started and enabled otherwise; search → book modal → confirmation flow; Cancel button only for cancellable bookings and status update on cancel |
| Landing page | `src/test/LandingPage.test.jsx` | 1 | Hero headline and register/login calls to action |
| **Frontend total** | | **6** | |

### Backend run output

**60 passed · 98% line coverage** (1,003 statements, 23 missed) against real PostgreSQL. The single warning is a local Windows notice that coverage fell back to its pure-Python tracer. Condensed below — the complete verbose output is in [`docs/test-reports/backend-test-report.txt`](docs/test-reports/backend-test-report.txt).

```text
============================= test session starts =============================
platform win32 -- Python 3.11.0, pytest-8.3.4, pluggy-1.7.0
django: version: 5.1.4, settings: config.settings (from ini)
rootdir: backend, configfile: pytest.ini
plugins: Faker-40.69.0, cov-6.0.0, django-4.9.0
collected 60 items

accounts/tests/test_auth.py ............................... 7 passed
events/tests/test_bookings.py .............................. 24 passed
events/tests/test_event_search.py .......................... 11 passed
events/tests/test_events.py ................................ 11 passed
events/tests/test_hardening.py ............................. 5 passed
events/tests/test_concurrency.py ........................... 2 passed

---------- coverage: platform win32, python 3.11.0-final-0 -----------
Name                                  Stmts   Miss  Cover   Missing
-------------------------------------------------------------------
accounts\admin.py                         7      0   100%
accounts\models.py                       39      7    82%   9, 11, 21-24, 50
accounts\serializers.py                  24      0   100%
accounts\services.py                     20      0   100%
accounts\views.py                        26      0   100%
events\filters.py                        53      2    96%   36, 42
events\models.py                         38      2    95%   43, 88
events\pagination.py                      5      0   100%
events\permissions.py                     5      0   100%
events\serializers.py                    58      2    97%   39, 51
events\services.py                       80      8    90%   32-33, 43-44, 84-85, 104-105
events\throttles.py                       5      0   100%
events\views.py                          83      2    98%   58-59
(migrations, apps, urls and test modules: 100%)
-------------------------------------------------------------------
TOTAL                                  1003     23    98%

======================= 60 passed, 1 warning in 38.58s ========================
```

### Frontend run output

**6 passed across 2 test files.** Full output and JUnit XML: [`docs/test-reports/`](docs/test-reports/).

```text
> frontend@0.0.0 test
> vitest run --reporter=verbose

 RUN  v4.1.12

 ✓ src/test/LandingPage.test.jsx > LandingPage > renders hero headline, auth links, and live PostgreSQL health pill  572ms
 ✓ src/test/BookingFlows.test.jsx > EventCard availability states > disables Book button when event is sold out  224ms
 ✓ src/test/BookingFlows.test.jsx > EventCard availability states > disables Book button when event has already started  17ms
 ✓ src/test/BookingFlows.test.jsx > EventCard availability states > enables Book button when seats are available for an upcoming event  22ms
 ✓ src/test/BookingFlows.test.jsx > EventsPage search and booking flow > lists events, searches by name, and books tickets via modal  682ms
 ✓ src/test/BookingFlows.test.jsx > MyBookingsPage cancellation flow > renders Cancel button only for cancellable bookings and updates status on cancel  82ms

 Test Files  2 passed (2)
      Tests  6 passed (6)
```

---

## Development Process (TDD)

The repository was created fresh for this assessment and developed in strict **Red → Green → Refactor** cycles, one sprint per feature. Every sprint follows the same commit rhythm:

| Sprint | 🔴 Red (failing tests first) | 🟢 Green (minimal implementation) | 🔵 Refactor |
| :--- | :--- | :--- | :--- |
| 0 · Setup | — | `chore: initialize Django backend, PostgreSQL Docker setup, and pytest config` | — |
| 1 · Auth | `test(accounts): add failing TDD tests for register and login endpoints` | `feat(accounts): implement JWT register and login endpoints` | — |
| 2 · Events CRUD | `test(events): add failing TDD tests for event CRUD and admin permissions` | `feat(events): implement protected Event CRUD endpoints and admin permissions` | — |
| 3 · Search | `test(events): add failing TDD tests for event search and filtering` | `feat(events): implement GET /api/events/search with django-filter` | `refactor(events): centralize shared auth and API client fixtures in conftest.py` |
| 4 · Bookings | `test(events): add failing tests for bookings, cancellations, and concurrency` | `feat(events): implement atomic row-locked bookings, seat additions, and cancellations` | — |
| 5 · Hardening | `test(core): add failing TDD tests for health check, auth profile, OpenAPI docs, and throttling` | `feat(core): add rate throttling, DB health check, OpenAPI docs, and /api/auth/me` | — |
| 6 · Frontend | UI tests (Vitest + RTL) alongside the components | `feat(frontend): …` scaffold, events dashboard, booking modal, my bookings, admin studio, landing page | — |
| 7 · Deploy | — | `chore(deploy): …` health checks, env templates, SPA rewrites | — |

Run `git log --oneline` to see the full history. Where a test run exposed a defect it was fixed before the Green commit (see [My AI Usage](#my-ai-usage)).

**Conventions**
- [Conventional Commits](https://www.conventionalcommits.org/) prefixes: `test`, `feat`, `refactor`, `fix`, `chore`, `docs`.
- Small, frequent, descriptive commits with a body explaining *why*.
- Every AI-assisted commit ends with a co-author trailer, separated by two blank lines:

```text
feat(events): implement atomic row-locked bookings, seat additions, and cancellations

Implemented POST /api/events/:id/book, POST /api/events/:id/add-seats, …


Co-authored-by: Gemini <gemini@users.noreply.github.com>
```

---

## Deployment

**Stack:** Neon (PostgreSQL) → Render (Django API) → Vercel (React SPA).

### 1. Database — Neon
Create a project and copy the connection string (it must end with `?sslmode=require`).

### 2. API — Render Web Service

| Setting | Value |
| :--- | :--- |
| Root directory | `backend` |
| Runtime | Python 3 (`PYTHON_VERSION=3.11.11`) |
| Build command | `pip install -r requirements.txt && python manage.py collectstatic --no-input && python manage.py migrate && python manage.py seed_data` |
| Start command | `gunicorn config.wsgi:application --workers 2 --threads 4 --timeout 60` |

Environment variables: `SECRET_KEY`, `DEBUG=False`, `DATABASE_URL`, `ALLOWED_HOSTS=<service>.onrender.com`, `CORS_ALLOWED_ORIGINS=<every frontend origin, comma-separated>`, `CSRF_TRUSTED_ORIGINS=https://<service>.onrender.com,<frontend origins>`.

Verify: `/api/health` returns `{"status":"ok","database":"connected"}` and `/api/docs` loads Swagger UI.

### 3. Frontend — Vercel

| Setting | Value |
| :--- | :--- |
| Root directory | `frontend` |
| Framework preset | Vite |
| Env var | `VITE_API_BASE_URL=https://<service>.onrender.com/api` (as a plain config variable, not a secret) |

`frontend/vercel.json` rewrites every path to `index.html`, so refreshing `/bookings` or `/admin` doesn't 404.

### 4. Custom domain
Add the domain in Vercel (**Settings → Domains**), create the `CNAME` record Vercel shows at your DNS provider, and then add the new origin (`https://eventpulse.shushant.me`) to `CORS_ALLOWED_ORIGINS` on Render and redeploy.

---

## Assessment Requirements Checklist

| Requirement | Status | Where |
| :--- | :---: | :--- |
| Auth: register + login with JWT | ✅ | `accounts/` · `/api/auth/*` |
| Protected event routes | ✅ | JWT default permission on every events/bookings view |
| `POST /api/events` (admin) | ✅ | `EventListCreateView` + `IsAdminRole` |
| `GET /api/events` (upcoming only) | ✅ | `list_upcoming_events` |
| `GET /api/events/search` — name, venue, category, date range, price range | ✅ | `events/filters.py` |
| `PUT` / `DELETE /api/events/:id` (admin) | ✅ | `EventDetailView` |
| `POST /api/events/:id/book` with `{"tickets": 2}` | ✅ | `book_tickets` (row-locked) |
| `POST /api/events/:id/add-seats` (admin) | ✅ | `add_event_seats` |
| `GET /api/bookings/me` | ✅ | `MyBookingsListView` |
| `POST /api/bookings/:id/cancel` — owner only, pre-event only, not twice | ✅ | `cancel_booking` |
| Event fields: id, unique code, name, venue, category, date/time, price, seats | ✅ | `Event` model |
| Unique event code | ✅ | Case-insensitive DB unique constraint |
| Tickets whole number ≥ 1 and ≤ seats available | ✅ | `StrictPositiveIntegerField` + service check |
| No booking of past events | ✅ | Checked inside the locked transaction |
| Booking stores user, event, tickets, total price, booked-at, status | ✅ | `Booking` model (price snapshot) |
| Cancellation returns seats | ✅ | Atomic, tested incl. concurrency |
| SPA with React + Tailwind | ✅ | `frontend/` |
| Register / login forms | ✅ | `AuthPage` |
| Dashboard of upcoming events | ✅ | `EventsPage` |
| Search and filter UI | ✅ | Search bar + advanced filters |
| Book button disabled when sold out / started | ✅ | `EventCard` (unit-tested) |
| My Bookings with Cancel | ✅ | `MyBookingsPage` |
| Admin UI: add / update / delete events, add seats | ✅ | `AdminPage` |
| Responsive, attractive design | ✅ | Tailwind, mobile-first grids |
| TDD with visible Red-Green-Refactor history | ✅ | See [Development Process](#development-process-tdd) |
| Clean code / SOLID | ✅ | Layered `models → services → serializers → views` |
| AI co-author trailers on assisted commits | ✅ | See [My AI Usage](#my-ai-usage) |
| README with setup, screenshots, **My AI Usage** | ✅ | This file |
| Test report | ✅ | [Testing & Test Report](#testing--test-report) |
| `prompts/` folder with unedited AI chat history | ✅ | [Prompts Archive](#prompts-archive) |
| Live deployment (optional) | ✅ | [Live Deployment](#live-deployment) |

---

## Security Notes

- **Secrets stay out of Git.** `.env` is git-ignored; only `.env.example` templates are committed. See the incident note in [My AI Usage](#my-ai-usage).
- **Roles are server-authoritative.** Registration ignores any client-supplied `role`, and admin endpoints return `403` for regular users.
- **Passwords** are hashed by Django and validated (minimum length 8, common-password and numeric-only checks).
- **Production hardening** when `DEBUG=False`: secure session/CSRF cookies and `SECURE_PROXY_SSL_HEADER`.
- **Rate limiting** protects auth and booking endpoints from abuse.
- **Demo credentials are for demonstration only.** For any shared or long-lived deployment, set `SEED_ADMIN_PASSWORD` / `SEED_USER_PASSWORD` to private values. The seeded admin is created through Django's `create_superuser`, so it also has access to Django's `/admin/` panel; demote it to `role=admin` with `is_staff=False, is_superuser=False` if you only want React Admin Studio access.
- The Vite bundle is public: only non-secret values (the API URL) belong in `VITE_*` variables.

---

## Troubleshooting

Issues hit while building and deploying this project, and their fixes:

| Symptom | Cause | Fix |
| :--- | :--- | :--- |
| `pytest` → `ImproperlyConfigured: Requested setting REST_FRAMEWORK, but settings are not configured` | `pytest` was run from the repo root, so `backend/pytest.ini` wasn't loaded | `cd backend` first |
| Browser console: **CORS error** while the `OPTIONS` preflight returns `200` | The page's exact origin isn't in `CORS_ALLOWED_ORIGINS`, so no `Access-Control-Allow-Origin` header is sent | Add the origin (scheme + host, no slash), redeploy the API, hard-refresh |
| Render build fails with `corsheaders.E014` | Origin in `CORS_ALLOWED_ORIGINS` ends in `/` | Remove the trailing slash |
| API returns an HTML **`Bad Request (400)`** page | Django `DisallowedHost` — `ALLOWED_HOSTS` doesn't match the Render hostname | Set `ALLOWED_HOSTS` to the bare hostname (no `https://`, no path) |
| Registering returns **`404`** on the live site | `VITE_API_BASE_URL` is missing the `/api` suffix | Set it to `https://<service>.onrender.com/api`, then **redeploy** (Vite bakes env vars in at build time) |
| Vercel won't let you change an env var to "Config" | It was saved as a *Secret* | Delete it and re-add it as a plain variable |
| Refreshing `/bookings` on Vercel gives `404` | No SPA fallback | `frontend/vercel.json` rewrite (already included) |
| First request is very slow | Render/Neon free tiers wake from sleep | Wait ~30–60 s; `conn_health_checks` prevents stale-connection `500`s |
| Signing out lands on `/login` instead of the landing page | Route guard fired before navigation finished | Fixed with a manual-logout flag in `AuthContext` / `ProtectedRoute` |

---

## Design Trade-offs & Future Work

Honest notes on what was a deliberate scope decision:

- **Search at scale.** Name/venue search uses `ILIKE '%…%'`, which B-tree indexes can't accelerate. Fine at this size; for large catalogues add `pg_trgm` GIN indexes (or full-text search).
- **Rate-limit storage.** DRF throttling uses Django's cache. With the default per-process cache and two Gunicorn workers, limits are per-worker. Use Redis as the cache backend for exact global limits.
- **Token storage.** JWTs live in `localStorage` for SPA simplicity. `httpOnly` cookies would reduce XSS exposure at the cost of CSRF handling.
- **Deleting an event cascades to its bookings.** For a real business, prefer `PROTECT` or a soft-delete/cancel-all flow so financial history survives.
- **Admin listing.** The Admin Studio loads the first page of upcoming events; pagination controls and past-event management are natural next steps.
- **Out of scope:** payments, seat maps, email/SMS confirmations, waiting lists and refunds workflow.
- **Possible next steps:** Redis cache + Celery for notifications, idempotency keys for booking retries, CI pipeline running both test suites on every push, load testing with Locust/k6.

---

## My AI Usage

I used AI assistants throughout this project, and I want to be explicit about where they helped, where I had to step in, and where they were wrong.

### Tools

| Tool | Role |
| :--- | :--- |
| **Google Gemini** | Primary pair-programming partner: architecture and concurrency design, sprint plan, Red/Green/Refactor test and implementation drafts for the backend, the React frontend, and the deployment walkthrough |
| **Claude (Anthropic)** | Secondary assistant: diagnosing deployment and CORS errors, recovering from an accidentally committed `.env`, networking the dev servers across devices, and redesigning the landing page |

### How I worked with them

I drove the project **sprint by sprint** (Setup → Auth → Events → Search → Bookings → Hardening → Frontend → Deploy). For each sprint the loop was:

1. Ask the AI for the **failing tests first** (Red), run them myself and confirm they fail for the right reason, and commit.
2. Ask for the **minimal implementation** (Green), run the suite locally against real PostgreSQL, and commit.
3. **Refactor** once the suite was green (for example, extracting shared fixtures into `conftest.py`).

When something failed I pasted the **exact traceback or log** back into the assistant rather than asking it to guess.

### What the AI contributed

| Area | AI contribution |
| :--- | :--- |
| Architecture | Layered `models → services → serializers → views → permissions` structure; `select_for_update()` locking strategy; DB constraints and indexes; slash-less URL design |
| Tests | Drafts of the pytest suites (auth, CRUD, search, bookings), the `threading.Barrier` concurrency tests, throttling tests, and the Vitest/RTL UI tests |
| Backend code | Services, serializers (including the strict integer field), permissions, filters, throttling, health check, OpenAPI config, `seed_data` command |
| Frontend | Vite + Tailwind scaffold, Axios client with silent refresh, `AuthContext`, route guards, events dashboard, booking modal, My Bookings, admin studio |
| Landing page | Initial page by Gemini; I then had Claude simplify it into a calmer navbar, hero and sections while keeping my colours and typography |
| DevOps | Neon + Render + Vercel configuration, env-var templates, `vercel.json`, custom-domain DNS steps |
| Debugging | CORS, `ALLOWED_HOSTS`, env-var, and git-history problems (below) |

### Where I had to intervene — and where the AI was wrong or incomplete

1. **A date-handling bug that only the tests caught.** The AI's first search filter parsed `YYYY-MM-DD` with `parse_datetime()` before `parse_date()`. On Python 3.11 / Django 5.1 this resolved plain dates to midnight, so an `end_date` silently excluded the whole final day. My own test run (`test_search_by_plain_date_includes_entire_end_day`) failed, and the coverage report showed the date-only branch (`filters.py` lines 32–33) was never executed. I took that evidence back to the assistant and we fixed the parser order before committing the Green phase.
2. **Test-runner configuration.** Running `pytest` from the repo root failed because `pytest.ini` lives in `backend/`. I diagnosed this from the output (`configfile: pytest.ini` missing) and ran tests from the correct directory.
3. **Hard-coded demo credentials in the frontend.** The generated login page embedded one-click demo buttons with literal passwords, including the admin's. I questioned whether that was safe before deploying, and the review concluded it was an anti-pattern: anyone on a public deployment could click "Admin Demo" and delete events, and the seeded admin was also a Django superuser. The demo credentials are documented in this README and the seed command instead, and the guidance on demoting the seeded admin is in [Security Notes](#security-notes).
4. **Deployment errors the AI couldn't foresee.** I debugged real failures against live logs and DevTools: Django `DisallowedHost` (`ALLOWED_HOSTS` had a scheme), a `404` on register (missing `/api` in `VITE_API_BASE_URL`, which also needs a rebuild), a Render build failure from a trailing slash in `CORS_ALLOWED_ORIGINS` (`corsheaders.E014`), a Vercel variable saved as a secret, DNS for the custom domain, and a CORS failure on the custom domain until its origin was added.
5. **UX defect.** After deployment I noticed that signing out sent users to `/login` instead of the landing page and had the guard fixed.
6. **Leaked `.env` — a mistake of mine, fixed with AI help.** I accidentally committed `backend/.env` and pushed it. With Claude's guidance I removed it from the index, added it to `.gitignore`, **rewrote history** with `git filter-repo` to purge it from every commit (working around a Windows `filter-repo` launch error), verified with `git log --all -- backend/.env` that nothing remained, and force-pushed. I treated every value that had been in that file as compromised. Because history was rewritten once, commit hashes changed, but the Red/Green/Refactor sequence and messages were preserved. I also removed accidentally tracked coverage and cache artifacts.

### What I did myself

- Chose the stack and the high-load focus, and set the visual direction (clean and bright, not dark/purple).
- Ran **every** test suite locally against a real PostgreSQL container, reviewed each diff, ran the migrations, and exercised the full flows in the browser (register → search → book → cancel; admin create/edit/delete/add-seats).
- Provisioned and configured Neon, Render, Vercel and the custom domain, and captured the screenshots of the running app.

### Attribution

Commits that contain AI-assisted work carry a trailer in the required format, after two blank lines:

```text
Co-authored-by: Gemini <gemini@users.noreply.github.com>
Co-authored-by: Claude <claude@users.noreply.github.com>
```

### Reflection

- **What worked well.** Pairing strict TDD with an AI assistant sped up boilerplate and, especially, **edge-case test generation** — boolean/float ticket counts, case-insensitive codes, and multi-threaded race tests I might not have written by hand. Writing tests first also gave me an objective way to judge the AI's code instead of trusting it.
- **What required human oversight.** AI-generated code still hit real-world issues — Python/Django version behaviour, test-runner configuration, CORS and environment variables, and insecure convenience shortcuts. Only local execution against real PostgreSQL and live deployment logs caught these. The assistants were most useful when given exact error output, and least reliable when asked about my specific environment from memory.
- **Ownership.** I kept commits small and granular, read every change before committing it, and can explain each layer of the system — from the row-lock in `book_tickets` to the Axios refresh interceptor.

The complete, unedited conversations are in [`prompts/`](#prompts-archive).

---

## Project Structure

```
.
├── backend/
│   ├── config/                 settings.py, urls.py, views.py (health), wsgi.py
│   ├── accounts/               custom User model, JWT services, serializers, views, tests/
│   ├── events/
│   │   ├── models.py           Event, Booking (+ constraints and indexes)
│   │   ├── services.py         book / cancel / add-seats / search (row-locked)
│   │   ├── serializers.py, views.py, urls.py
│   │   ├── filters.py, permissions.py, pagination.py, throttles.py
│   │   ├── management/commands/seed_data.py
│   │   └── tests/              conftest.py, test_events, test_event_search,
│   │                           test_bookings, test_concurrency, test_hardening
│   ├── requirements.txt
│   ├── pytest.ini
│   └── .env.example
├── frontend/
│   ├── src/                    (see Frontend section)
│   ├── vercel.json
│   └── .env.example
├── docs/screenshots/           README screenshots
├── prompts/                    unedited AI chat history
├── docker-compose.yml          local PostgreSQL 16
└── README.md
```

---

## Prompts Archive

The `prompts/` folder at the repository root holds the **unedited** AI conversations for this assessment — not summarised, rewritten or converted. Only credentials and personal identifiers were redacted where they appeared.

```
prompts/
├── gemini-chat-history.pdf      # full Gemini conversation (sprints 0–7, deployment fixes)
└── claude-chat-history.*        # Claude conversation (debugging, .env cleanup, landing page)
```

---

<sub>Built for the Incubyte TDD Kata — Event Ticket Booking System · December 2026</sub>
