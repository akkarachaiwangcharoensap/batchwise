import type { Metadata } from "next";
import Settings from "@/components/Settings";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; returnTo?: string }>;
}) {
  const { from, returnTo } = await searchParams;
  const browseFrom =
    typeof from === "string" && (from === "/" || from.startsWith("/?"))
      ? from
      : undefined;
  return (
    <Settings
      browseFrom={browseFrom}
      returnTo={returnTo === "/data#update" ? returnTo : undefined}
    />
  );
}
