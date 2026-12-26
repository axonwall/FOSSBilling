"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { fbPost } from "@/lib/browser";

interface CartView {
  subtotal?: number;
  discount?: number;
  total?: number;
  items?: { id: number; title?: string; quantity?: number; total?: number; setup_price?: number; discount?: number }[];
  currency?: { code?: string };
}

interface Gateway {
  id: number;
  code?: string;
  name?: string;
}

interface CheckoutResult {
  gateway_id?: number | string | null;
  invoice_hash?: string | null;
  order_id?: number | null;
  orders?: number[];
}

/**
 * Checkout — loads the guest cart and the enabled gateways, then places
 * the order with client/cart/checkout (client login required; the cart
 * itself is the guest session cart, kept across sign-in).
 */
export default function CheckoutPage() {
  const router = useRouter();
  const [cart, setCart] = useState<CartView | null>(null);
  const [gateways, setGateways] = useState<Gateway[]>([]);
  const [gatewayId, setGatewayId] = useState("");
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([
      fbPost<CartView>("guest", "cart", "get", {}),
      fbPost<Gateway[]>("guest", "invoice", "gateways", {}),
    ])
      .then(([c, g]) => {
        setCart(c);
        setGateways(g);
        if (g[0]) setGatewayId(String(g[0].id));
      })
      .catch((err) => setMessage(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    setBusy(true);
    try {
      const result = await fbPost<CheckoutResult>("client", "cart", "checkout", {
        gateway_id: gatewayId,
      });
      if (result.invoice_hash) {
        router.push(`/invoices/${result.invoice_hash}`);
      } else if (result.order_id) {
        router.push(`/orders/${result.order_id}`);
      } else {
        router.push("/orders");
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const items = cart?.items ?? [];
  const currency = cart?.currency?.code ?? "";
  const needsLogin = message !== null && /authentication/i.test(message);

  return (
    <main className="mx-auto max-w-3xl p-8">
      <h1 className="text-2xl font-semibold">Checkout</h1>
      {loading ? (
        <p className="mt-4 text-sm text-zinc-600">Loading checkout…</p>
      ) : message && !cart ? (
        <p className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm">
          Could not load checkout: {message}
        </p>
      ) : items.length === 0 ? (
        <p className="mt-4 text-sm text-zinc-600">
          Your cart is empty.{" "}
          <Link href="/products" className="text-blue-700 underline">
            Browse products
          </Link>
        </p>
      ) : (
        <form onSubmit={submit} className="mt-6 space-y-4">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b text-zinc-500">
                <th className="py-2">Item</th>
                <th>Qty</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.id} className="border-b">
                  <td className="py-2">{it.title ?? ""}</td>
                  <td>{it.quantity ?? 1}</td>
                  <td>
                    {(it.total ?? 0) + (it.setup_price ?? 0) - (it.discount ?? 0)} {currency}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="text-sm">
              {(cart?.discount ?? 0) > 0 && (
                <tr>
                  <td colSpan={2} className="text-right text-zinc-500">
                    Discount
                  </td>
                  <td>
                    −{cart?.discount} {currency}
                  </td>
                </tr>
              )}
              <tr className="font-semibold">
                <td colSpan={2} className="text-right">
                  Total
                </td>
                <td>
                  {cart?.total ?? 0} {currency}
                </td>
              </tr>
            </tfoot>
          </table>
          <label className="block text-sm">
            <span className="text-zinc-500">Payment method</span>
            <select
              className="mt-1 w-full rounded border px-3 py-2"
              value={gatewayId}
              onChange={(e) => setGatewayId(e.target.value)}
              required
            >
              {gateways.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name ?? g.code ?? `Gateway ${g.id}`}
                </option>
              ))}
            </select>
          </label>
          <button
            className="rounded bg-zinc-900 px-4 py-2 text-white disabled:opacity-50"
            type="submit"
            disabled={busy}
          >
            {busy ? "Placing order…" : "Place order"}
          </button>
          {message && (
            <p className="text-sm text-red-700">
              {message}
              {needsLogin && (
                <>
                  {" "}
                  <Link href="/login" className="text-blue-700 underline">
                    Sign in
                  </Link>{" "}
                  to check out — your cart is kept.
                </>
              )}
            </p>
          )}
        </form>
      )}
    </main>
  );
}
