"use client";

import { useEffect, useState } from "react";
import { fbPost } from "@/lib/browser";

interface Gateway {
  id: number;
  code?: string;
  name?: string;
}

interface PaymentResult {
  iframe?: boolean;
  type?: string;
  service_url?: string;
  subscription?: boolean;
  result?: string;
}

/**
 * Pay this invoice — guest/invoice/gateways for the method list, then
 * guest/invoice/payment, which returns the gateway's payment HTML
 * (PayPal form, Custom instructions, …). The HTML is rendered as-is:
 * it is the gateway adapter's own markup for this invoice.
 */
export default function PayInvoiceForm({
  hash,
  status,
  total,
  currency,
}: {
  hash: string;
  status?: string;
  total?: string | number;
  currency?: string;
}) {
  const [gateways, setGateways] = useState<Gateway[]>([]);
  const [gatewayId, setGatewayId] = useState("");
  const [html, setHtml] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    fbPost<Gateway[]>("guest", "invoice", "gateways", {})
      .then((g) => {
        setGateways(g);
        if (g[0]) setGatewayId(String(g[0].id));
      })
      .catch((err) => setMessage(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoaded(true));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    setBusy(true);
    try {
      const result = await fbPost<PaymentResult>("guest", "invoice", "payment", {
        hash,
        gateway_id: gatewayId,
      });
      setHtml(result.result ?? "");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  if (status === "paid") {
    return <p className="mt-6 rounded-lg border bg-white p-4 text-sm">This invoice is paid.</p>;
  }

  return (
    <section className="mt-6 rounded-lg border bg-white p-4">
      <h2 className="font-medium">Pay this invoice</h2>
      <p className="mt-1 text-sm text-zinc-600">
        Amount due: {total ?? ""} {currency ?? ""}
      </p>
      {html !== null ? (
        <div className="mt-4 rounded border p-4 text-sm">
          <div dangerouslySetInnerHTML={{ __html: html }} />
        </div>
      ) : (
        <form onSubmit={submit} className="mt-4 flex flex-wrap items-end gap-2">
          <label className="block text-sm">
            <span className="text-zinc-500">Payment method</span>
            <select
              className="mt-1 rounded border px-3 py-2"
              value={gatewayId}
              onChange={(e) => setGatewayId(e.target.value)}
              required
              disabled={!loaded}
            >
              {gateways.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name ?? g.code ?? `Gateway ${g.id}`}
                </option>
              ))}
            </select>
          </label>
          <button
            className="rounded bg-zinc-900 px-4 py-2 text-sm text-white disabled:opacity-50"
            type="submit"
            disabled={busy || !loaded}
          >
            {busy ? "Loading payment…" : "Pay now"}
          </button>
        </form>
      )}
      {message && <p className="mt-4 text-sm text-red-700">{message}</p>}
    </section>
  );
}
