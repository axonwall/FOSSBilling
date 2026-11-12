"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { fbPost } from "@/lib/browser";

interface CartItem {
  id: number;
  product_id: number;
  title?: string;
  quantity?: number;
  price?: number;
  setup_price?: number;
  discount?: number;
  total?: number;
  period?: string;
}

interface CartView {
  promocode?: string | null;
  discount?: number;
  subtotal?: number;
  total?: number;
  items?: CartItem[];
  currency?: { code?: string };
}

/** Guest cart — guest/cart/get, remove_item, apply_promo, remove_promo via fbPost. */
export default function CartPage() {
  const [cart, setCart] = useState<CartView | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [promo, setPromo] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    fbPost<CartView>("guest", "cart", "get", {})
      .then((result) => {
        setCart(result);
        setMessage(null);
      })
      .catch((err) => setMessage(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function removeItem(id: number) {
    setMessage(null);
    try {
      await fbPost<boolean>("guest", "cart", "remove_item", { id });
      load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    }
  }

  async function applyPromo(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    try {
      await fbPost<boolean>("guest", "cart", "apply_promo", { promocode: promo });
      setPromo("");
      load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    }
  }

  async function removePromo() {
    setMessage(null);
    try {
      await fbPost<boolean>("guest", "cart", "remove_promo", {});
      load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    }
  }

  const items = cart?.items ?? [];
  const currency = cart?.currency?.code ?? "";

  return (
    <main className="mx-auto max-w-3xl p-8">
      <h1 className="text-2xl font-semibold">Cart</h1>
      {loading ? (
        <p className="mt-4 text-sm text-zinc-600">Loading cart…</p>
      ) : message && !cart ? (
        <p className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm">
          Could not load the cart: {message}
        </p>
      ) : items.length === 0 ? (
        <p className="mt-4 text-sm text-zinc-600">
          Your cart is empty.{" "}
          <Link href="/products" className="text-blue-700 underline">
            Browse products
          </Link>
        </p>
      ) : (
        <>
          <table className="mt-4 w-full text-left text-sm">
            <thead>
              <tr className="border-b text-zinc-500">
                <th className="py-2">Item</th>
                <th>Qty</th>
                <th>Price</th>
                <th>Total</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.id} className="border-b">
                  <td className="py-2">
                    {it.title ?? `Product ${it.product_id}`}
                    {it.period ? <span className="text-zinc-500"> ({it.period})</span> : null}
                    {(it.setup_price ?? 0) > 0 ? (
                      <span className="block text-xs text-zinc-500">
                        incl. {it.setup_price} setup
                      </span>
                    ) : null}
                  </td>
                  <td>{it.quantity ?? 1}</td>
                  <td>
                    {it.price ?? 0} {currency}
                  </td>
                  <td>
                    {(it.total ?? 0) + (it.setup_price ?? 0) - (it.discount ?? 0)} {currency}
                  </td>
                  <td>
                    <button
                      className="text-sm text-blue-700 underline"
                      type="button"
                      onClick={() => removeItem(it.id)}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="text-sm">
              <tr>
                <td colSpan={3} className="py-2 text-right text-zinc-500">
                  Subtotal
                </td>
                <td>
                  {cart?.subtotal ?? 0} {currency}
                </td>
                <td />
              </tr>
              {(cart?.discount ?? 0) > 0 && (
                <tr>
                  <td colSpan={3} className="text-right text-zinc-500">
                    Discount{cart?.promocode ? ` (${cart.promocode})` : ""}
                  </td>
                  <td>
                    −{cart?.discount} {currency}
                  </td>
                  <td>
                    <button
                      className="text-sm text-blue-700 underline"
                      type="button"
                      onClick={removePromo}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              )}
              <tr className="font-semibold">
                <td colSpan={3} className="text-right">
                  Total
                </td>
                <td>
                  {cart?.total ?? 0} {currency}
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
          <form onSubmit={applyPromo} className="mt-4 flex gap-2">
            <input
              className="rounded border px-3 py-2 text-sm"
              placeholder="Promo code"
              value={promo}
              onChange={(e) => setPromo(e.target.value)}
            />
            <button className="rounded border px-3 py-2 text-sm" type="submit">
              Apply promo
            </button>
          </form>
          <div className="mt-6 flex gap-4">
            <Link href="/products" className="text-sm text-blue-700 underline">
              Continue shopping
            </Link>
            <Link
              href="/checkout"
              className="rounded bg-zinc-900 px-4 py-2 text-sm text-white"
            >
              Checkout
            </Link>
          </div>
        </>
      )}
      {message && cart && <p className="mt-4 text-sm text-red-700">{message}</p>}
    </main>
  );
}
