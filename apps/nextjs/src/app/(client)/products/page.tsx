import Link from "next/link";
import { fbCall } from "@/lib/fossbilling";

export const dynamic = "force-dynamic";

interface ProductRow {
  id: number;
  type?: string;
  title?: string;
  description?: string | null;
  price_starting_from?: number;
  pricing?: {
    type?: string;
    once?: { price?: number };
  };
}

/**
 * Public product catalog — guest/product/get_list via the seam.
 * Domain products are listed by the API but excluded here: ordering one
 * needs the domain checker (register/transfer/owndomain config), which
 * this minimal guest purchase flow does not collect.
 */
export default async function ProductsPage() {
  let products: ProductRow[] = [];
  let error: string | null = null;
  try {
    const data = (await fbCall("guest", "product", "get_list", {
      page: 1,
      per_page: 100,
    })) as { list?: ProductRow[] } | ProductRow[];
    const list = Array.isArray(data) ? data : (data.list ?? []);
    products = list.filter((p) => p.type !== "domain");
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  return (
    <main className="mx-auto max-w-3xl p-8">
      <h1 className="text-2xl font-semibold">Products</h1>
      {error ? (
        <p className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm">
          Could not load the catalog: {error}
        </p>
      ) : products.length === 0 ? (
        <p className="mt-4 text-sm text-zinc-600">No products available yet.</p>
      ) : (
        <ul className="mt-6 space-y-4">
          {products.map((p) => (
            <li key={p.id} className="rounded-lg border bg-white p-4">
              <div className="flex items-baseline justify-between gap-4">
                <Link
                  href={`/products/${p.id}`}
                  className="font-medium text-blue-700 underline"
                >
                  {p.title ?? `Product ${p.id}`}
                </Link>
                <span className="text-sm text-zinc-600">
                  {p.pricing?.type === "free"
                    ? "Free"
                    : `from ${p.price_starting_from ?? p.pricing?.once?.price ?? 0}`}
                </span>
              </div>
              {p.description ? (
                <p className="mt-1 text-sm text-zinc-600">{p.description}</p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-6 text-sm">
        <Link href="/cart" className="text-blue-700 underline">
          View cart
        </Link>
      </p>
    </main>
  );
}
