import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import SiteNavigation, { NavigationBar } from "@/components/SiteNavigation";
import "@fontsource-variable/inter";
import "./globals.css";
import UserDataProvider from "@/components/UserDataProvider";

export const metadata: Metadata = {
  title: {
    default: "Flyers · Grocery deals & watchlists",
    template: "%s · Flyers",
  },
  description: "Browse grocery flyers, save deals and plan your weekly shop.",
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
  colorScheme: "light",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>
        <UserDataProvider>
          <Suspense fallback={<NavigationBar />}>
            <SiteNavigation />
          </Suspense>
          {children}
        </UserDataProvider>
      </body>
    </html>
  );
}
