import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import localFont from "next/font/local";
import SiteNavigation, { NavigationBar } from "@/components/SiteNavigation";
import "@fontsource-variable/inter";
import "./globals.css";
import UserDataProvider from "@/components/UserDataProvider";

const icons = localFont({
  src: "./fonts/bootstrap-ui.woff2",
  variable: "--font-icons",
  display: "block",
  weight: "400",
  preload: true,
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: {
    default: "Batchwise · Canadian grocery deals & planning",
    template: "%s · Batchwise",
  },
  description:
    "Compare Canadian grocery flyer prices by quantity, save worthwhile offers and plan your next grocery shop with Batchwise.",
};

export const viewport: Viewport = {
  themeColor: "#087f72",
  colorScheme: "light",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={icons.variable} data-scroll-behavior="smooth">
      <body>
        <UserDataProvider>
          <a className="skip-link" href="#main-content">
            Skip to content
          </a>
          <Suspense fallback={<NavigationBar />}>
            <SiteNavigation />
          </Suspense>
          <div id="main-content" tabIndex={-1}>
            {children}
          </div>
        </UserDataProvider>
      </body>
    </html>
  );
}
