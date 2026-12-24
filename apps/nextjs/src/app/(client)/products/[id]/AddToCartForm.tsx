"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { fbPost } from "@/lib/browser";

interface PeriodOption {
  code: string;
  price: number;
  setup: number;
  enabled: boolean;
  title: string;
}

/** Add-to-cart form — guest/cart/add_item via the proxy (fbPost primes + sends CSRF). */
export default function AddToCartForm({
  productId,
  pricingType,
  periods,
  allowQuantity,
}: {
  productId: number;
  pricingType: string;
  periods: PeriodOption[];
  allowQuantity: boolean;
}) {
  const router = useRouter();
  const enabledPeriods = periods.filter((p) => p.enabled);
  const [period, setPeriod] = useState(enabledPeriods[0]?.code ?? "");
  const [quantity, setQuantity] = useState(1);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const needsPeriod = pricingType === "recurrent";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    setBusy(true);
    try {
      const params: Record<string, string | number> = { id: productId, multiple: 1 };
      if (needsPeriod) params.period = period;
      if (allowQuantity) params.quantity = quantity;
      await fbPost<boolean>("guest", "cart", "add_item", params);
      router.push("/cart");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-6 space-y-3">
      {needsPeriod && (
        <label className="block text-sm">
          <span className="text-zinc-500">Billing period</span>
          <select
            className="mt-1 w-full rounded border px-3 py-2"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            required
          >
            {enabledPeriods.map((p) => (
              <option key={p.code} value={p.code}>
                {p.title} — {p.price}
                {p.setup > 0 ? ` (+${p.setup} setup)` : ""}
              </option>
            ))}
          </select>
        </label>
      )}
      {allowQuantity && (
        <label className="block text-sm">
          <span className="text-zinc-500">Quantity</span>
          <input
            className="mt-1 w-full rounded border px-3 py-2"
            type="number"
            min={1}
            value={quantity}
            onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
          />
        </label>
      )}
      <button
        className="rounded bg-zinc-900 px-4 py-2 text-white disabled:opacity-50"
        type="submit"
        disabled={busy || (needsPeriod && enabledPeriods.length === 0)}
      >
        {busy ? "Adding…" : "Add to cart"}
      </button>
      {message && <p className="text-sm text-red-700">{message}</p>}
    </form>
  );
}
