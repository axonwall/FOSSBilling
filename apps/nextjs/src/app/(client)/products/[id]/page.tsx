import Link from "next/link";
import { fbCall } from "@/lib/fossbilling";
import AddToCartForm from "./AddToCartForm";

export const dynamic = "force-dynamic";

interface Pricing {
  type?: string;
  free?: { price?: number; setup?: number };
  once?: { price?: number; setup?: number };
  recurrent?: Record<string, { price?: number; setup?: number; enabled?: boolean; title?: string }> | never[];
}

interface Product {
  id: number;
  type?: string;
  title?: string;
  slug?: string;
  description?: string | null;
  unit?: string | null;
  price_starting_from?: number;
  allow_quantity_select?: boolean;
  pricing?: Pricing;
}

/** Product detail — guest/product/get via the seam, plus the add-to-cart form. */
export default async function ProductDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let product: Product | null = null;
  let error: string | null = null;
  try {
    product = (await fbCall("guest", "product", "get", { id })) as Product;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  const pricing = product?.pricing;
  const recurrent =
    pricing?.type === "recurrent" && pricing.recurrent && !Array.isArray(pricing.recurrent)
      ? Object.entries(pricing.recurrent).map(([code, v]) => ({
          code,
          price: v.price ?? 0,
          setup: v.setup ?? 0,
          enabled: !!v.enabled,
          title: v.title ?? code,
        }))
      : [];

  return (
    <main className="mx-auto max-w-3xl p-8">
      <Link href="/products" className="text-sm text-blue-700 underline">
        ← Products
      </Link>
      {error || !product ? (
        <p className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm">
          {error ?? "Product not found."}
        </p>
      ) : (
        <>
          <h1 className="mt-2 text-2xl font-semibold">{product.title ?? `Product ${product.id}`}</h1>
          {product.description ? (
            <p className="mt-2 text-sm text-zinc-600">{product.description}</p>
          ) : null}
          <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
            {(
              [
                ["Type", product.type],
                ["Billing", pricing?.type],
                [
                  "Price",
                  pricing?.type === "free"
                    ? "Free"
                    : pricing?.type === "recurrent"
                      ? `from ${product.price_starting_from ?? ""}`
                      : `${pricing?.once?.price ?? ""}${pricing?.once?.setup ? ` (+${pricing.once.setup} setup)` : ""}`,
                ],
              ] as [string, unknown][]
            )
              .filter(([, v]) => v !== undefined && v !== null && v !== "")
              .map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-zinc-500">{k}</dt>
                  <dd>{String(v)}</dd>
                </div>
              ))}
          </dl>
          {product.type === "domain" ? (
            <p className="mt-6 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm">
              Domain registration and transfer need the domain checker, which this
              purchase flow does not include yet.
            </p>
          ) : (
            <AddToCartForm
              productId={product.id}
              pricingType={pricing?.type ?? "once"}
              periods={recurrent}
              allowQuantity={!!product.allow_quantity_select}
            />
          )}
        </>
      )}
    </main>
  );
}
