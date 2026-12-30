import { NavLink, useNavigate } from "react-router-dom";
import {
  Ticket,
  CalendarDays,
  ReceiptText,
  ShoppingCart,
  ShieldCheck,
  Wallet,
  LogOut,
  QrCode,
  BarChart3,
  Tag,
  User,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import { NotificationBell } from "./NotificationBell";

export function Navbar() {
  const { user, isAdmin, logout } = useAuth();
  const { cart } = useCart();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout({ manual: true });
    navigate("/", { replace: true });
  };

  const linkClass = ({ isActive }) =>
    `inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors ${
      isActive
        ? "bg-slate-900 text-white"
        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
    }`;

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center gap-4 lg:gap-6">
          <NavLink to="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-600 text-white shadow-xs">
              <Ticket className="h-5 w-5" />
            </span>
            <div>
              <span className="text-base font-bold tracking-tight text-slate-900">
                EventPulse
              </span>
              <span className="hidden text-[11px] font-medium text-slate-500 sm:block">
                Live Seat Booking
              </span>
            </div>
          </NavLink>

          <nav className="flex flex-wrap items-center gap-1">
            <NavLink to="/" end className={linkClass}>
              <CalendarDays className="h-4 w-4" />
              <span>Events</span>
            </NavLink>
            <NavLink to="/cart" className={linkClass}>
              <ShoppingCart className="h-4 w-4" />
              <span>Cart</span>
              {cart.total_tickets > 0 && (
                <span className="font-mono-num ml-0.5 rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                  {cart.total_tickets}
                </span>
              )}
            </NavLink>
            <NavLink to="/bookings" className={linkClass}>
              <ReceiptText className="h-4 w-4" />
              <span>My Bookings</span>
            </NavLink>
            {isAdmin && (
              <>
                <NavLink to="/admin" end className={linkClass}>
                  <ShieldCheck className="h-4 w-4" />
                  <span>Admin</span>
                </NavLink>
                <NavLink to="/admin/refunds" className={linkClass}>
                  <Wallet className="h-4 w-4" />
                  <span>Refunds</span>
                </NavLink>
                <NavLink to="/admin/check-in" className={linkClass}>
                  <QrCode className="h-4 w-4" />
                  <span>Check-In</span>
                </NavLink>
                <NavLink to="/admin/analytics" className={linkClass}>
                  <BarChart3 className="h-4 w-4" />
                  <span>Analytics</span>
                </NavLink>
                <NavLink to="/admin/promos" className={linkClass}>
                  <Tag className="h-4 w-4" />
                  <span>Promos</span>
                </NavLink>
              </>
            )}
          </nav>
        </div>

        <div className="flex items-center gap-2.5">
          <NotificationBell />

          <NavLink
            to="/account"
            aria-label="Account settings"
            className={({ isActive }) =>
              `inline-flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors ${
                isActive ? "bg-slate-100" : "hover:bg-slate-100"
              }`
            }
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 sm:hidden">
              <User className="h-4 w-4" />
            </span>
            <div className="hidden text-right sm:block">
              <p className="text-sm font-semibold leading-none text-slate-900">
                {user?.full_name}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                {isAdmin ? "Administrator" : user?.email}
              </p>
            </div>
          </NavLink>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </div>
    </header>
  );
}