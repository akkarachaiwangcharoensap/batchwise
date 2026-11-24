import PageHeader from "@/components/ui/PageHeader";
import type { Metadata } from "next";
import Link from "next/link";
import CustomReferences from "@/components/CustomReferences";
import PersonalDataNavigation from "@/components/PersonalDataNavigation";
import { isBrowseHref, utilityHref } from "@/lib/navigation";

export const metadata: Metadata = { title: "Custom references" };

export default async function ReferencesPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string }>;
}) {
  const { from } = await searchParams;
  const back =
    typeof from === "string" &&
    /^\/item\/\d+(?:\?[^#]*)?(?:#edit-(?:item|reference))?$/.test(from)
      ? from
      : utilityHref("/personal-data", isBrowseHref(from) ? from : undefined);
  const fromProduct = back.startsWith("/item/");
  return (
    <main className="settings-page references-page">
      <Link href={back} className="link-btn">
        {fromProduct ? "Back to product" : "Your data"}
      </Link>
      <PageHeader
        title="Custom references"
        description="Manage your personal average prices and reuse them on flyer products."
        icon="bookmark"
      >
        <p className="fineprint">
          Your library is private. A reference selected for a product listing is
          shared with other shoppers.
        </p>
      </PageHeader>
      <PersonalDataNavigation
        active="references"
        from={isBrowseHref(from) ? from : undefined}
      />
      <CustomReferences />
    </main>
  );
}
