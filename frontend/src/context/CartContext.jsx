import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  addCartItem,
  clearCart as clearCartApi,
  fetchCart,
  removeCartItem,
  updateCartItemQty,
} from "../api/cart";
import { useAuth } from "./AuthContext";

const EMPTY_CART = {
  items: [],
  item_count: 0,
  total_tickets: 0,
  subtotal_price: "0.00",
  has_unavailable_items: false,
};

const CartContext = createContext(null);

export function CartProvider({ children }) {
  const { isAuthenticated } = useAuth();
  const [cart, setCart] = useState(EMPTY_CART);
  const [loading, setLoading] = useState(false);

  const refreshCart = useCallback(async () => {
    if (!isAuthenticated) {
      setCart(EMPTY_CART);
      return;
    }
    setLoading(true);
    try {
      const data = await fetchCart();
      setCart(data);
    } catch {
      // Keep previous cart state on transient network failure
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    refreshCart();
  }, [refreshCart]);

  const addToCart = useCallback(async (eventId, tickets = 1) => {
    const data = await addCartItem(eventId, tickets);
    setCart(data);
    return data;
  }, []);

  const setItemQuantity = useCallback(async (itemId, tickets) => {
    const data = await updateCartItemQty(itemId, tickets);
    setCart(data);
    return data;
  }, []);

  const removeItem = useCallback(async (itemId) => {
    const data = await removeCartItem(itemId);
    setCart(data);
    return data;
  }, []);

  const clearCart = useCallback(async () => {
    const data = await clearCartApi();
    setCart(data);
    return data;
  }, []);

  const value = useMemo(
    () => ({
      cart,
      loading,
      refreshCart,
      addToCart,
      setItemQuantity,
      removeItem,
      clearCart,
    }),
    [cart, loading, refreshCart, addToCart, setItemQuantity, removeItem, clearCart]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error("useCart must be used within a CartProvider");
  }
  return ctx;
}