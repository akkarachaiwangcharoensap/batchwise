import PageHeader from "@/components/ui/PageHeader";
import type { Metadata } from "next";
import PersonalData from "@/components/PersonalData";
import PersonalDataNavigation from "@/components/PersonalDataNavigation";
import { isBrowseHref } from "@/lib/navigation";

export const metadata: Metadata = { title: "Your data" };

export default async function PersonalDataPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string }>;
}) {
  const { from } = await searchParams;
  return (
    <main className="settings-page">
      <PageHeader
        title="Your data"
        description="Manage your personal price references and back up your saved choices."
        icon="personal"
      ></PageHeader>
      <PersonalDataNavigation
        active="overview"
        from={isBrowseHref(from) ? from : undefined}
      />
      <PersonalData />
    </main>
  );
}
