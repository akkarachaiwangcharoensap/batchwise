import type { Metadata } from "next";
import Settings from "@/components/Settings";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string }>;
}) {
  const { from } = await searchParams;
  // Only return to the browse route; never accept arbitrary redirects.
  const returnTo = from === "/" || from?.startsWith("/?") ? from : "/";
  return <Settings returnTo={returnTo} />;
}
