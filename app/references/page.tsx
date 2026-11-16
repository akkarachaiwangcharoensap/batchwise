import type { Metadata } from "next";
import Link from "next/link";
import CustomReferences from "@/components/CustomReferences";

export const metadata: Metadata = { title: "Custom references" };

export default async function ReferencesPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string }>;
}) {
  const { from } = await searchParams;
  const back =
    from && /^\/item\/\d+(?:\?[^#]*)?(?:#edit-(?:item|reference))?$/.test(from)
      ? from
      : "/settings";
  return (
    <main className="settings-page references-page">
      <Link href={back} className="link-btn">
        ← {back === "/settings" ? "Settings" : "Back to product"}
      </Link>
      <header className="hero">
        <h1>Custom references</h1>
        <p>
          Manage your personal average prices and reuse them on flyer products.
        </p>
      </header>
      <CustomReferences />
    </main>
  );
}
