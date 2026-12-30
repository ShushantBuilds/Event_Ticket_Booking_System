import { Suspense, lazy } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { CartProvider } from "./context/CartContext";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { Navbar } from "./components/Navbar";
import { LandingPage } from "./pages/LandingPage";

const lazyNamed = (importer, exportName) =>
  lazy(() => importer().then((m) => ({ default: m[exportName] })));

const AuthPage = lazyNamed(() => import("./pages/AuthPage"), "AuthPage");
const EventsPage = lazyNamed(() => import("./pages/EventsPage"), "EventsPage");
const MyBookingsPage = lazyNamed(
  () => import("./pages/MyBookingsPage"),
  "MyBookingsPage"
);
const CartPage = lazyNamed(() => import("./pages/CartPage"), "CartPage");
const CheckoutPage = lazyNamed(
  () => import("./pages/CheckoutPage"),
  "CheckoutPage"
);
const AccountPage = lazyNamed(
  () => import("./pages/AccountPage"),
  "AccountPage"
);
const AdminPage = lazyNamed(() => import("./pages/AdminPage"), "AdminPage");
const AdminRefundsPage = lazyNamed(
  () => import("./pages/AdminRefundsPage"),
  "AdminRefundsPage"
);
const AdminCheckInPage = lazyNamed(
  () => import("./pages/AdminCheckInPage"),
  "AdminCheckInPage"
);
const AdminAnalyticsPage = lazyNamed(
  () => import("./pages/AdminAnalyticsPage"),
  "AdminAnalyticsPage"
);
const AdminPromosPage = lazyNamed(
  () => import("./pages/AdminPromosPage"),
  "AdminPromosPage"
);

function PageLoader() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-slate-900" />
    </div>
  );
}

function AppShell({ children }) {
  return (
    <div className="min-h-screen bg-[#F8F9FA]">
      <Navbar />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <Suspense fallback={<PageLoader />}>{children}</Suspense>
      </main>
    </div>
  );
}

function HomeRoute() {
  const { isAuthenticated, initializing } = useAuth();

  if (initializing) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F9FA]">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-slate-900" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <LandingPage />;
  }

  return (
    <AppShell>
      <EventsPage />
    </AppShell>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <CartProvider>
          <Suspense fallback={<PageLoader />}>
            <Routes>
              <Route path="/" element={<HomeRoute />} />
              <Route path="/login" element={<AuthPage mode="login" />} />
              <Route path="/register" element={<AuthPage mode="register" />} />
              <Route
                path="/cart"
                element={
                  <ProtectedRoute>
                    <AppShell>
                      <CartPage />
                    </AppShell>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/checkout"
                element={
                  <ProtectedRoute>
                    <AppShell>
                      <CheckoutPage />
                    </AppShell>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/bookings"
                element={
                  <ProtectedRoute>
                    <AppShell>
                      <MyBookingsPage />
                    </AppShell>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/account"
                element={
                  <ProtectedRoute>
                    <AppShell>
                      <AccountPage />
                    </AppShell>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin"
                element={
                  <ProtectedRoute requireAdmin>
                    <AppShell>
                      <AdminPage />
                    </AppShell>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/refunds"
                element={
                  <ProtectedRoute requireAdmin>
                    <AppShell>
                      <AdminRefundsPage />
                    </AppShell>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/check-in"
                element={
                  <ProtectedRoute requireAdmin>
                    <AppShell>
                      <AdminCheckInPage />
                    </AppShell>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/analytics"
                element={
                  <ProtectedRoute requireAdmin>
                    <AppShell>
                      <AdminAnalyticsPage />
                    </AppShell>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/promos"
                element={
                  <ProtectedRoute requireAdmin>
                    <AppShell>
                      <AdminPromosPage />
                    </AppShell>
                  </ProtectedRoute>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </CartProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}