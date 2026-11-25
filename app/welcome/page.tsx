import DisclosureTitle from "@/components/DisclosureTitle";
import type { Metadata } from "next";
import Link from "next/link";
import AppLogo from "@/components/AppLogo";
import Illustration from "@/components/Illustration";

export const metadata: Metadata = {
  title: "How it works",
  description:
    "Find grocery offers, compare store prices and monthly averages, plan your shopping and back up your lists.",
};

const features = [
  {
    title: "Revisit past weeks",
    text: "Pick a previous flyer week to see offers still stored in the app. Move between weeks with your search and filters in place.",
    href: "/?period=past",
    action: "View flyer history",
  },
  {
    title: "Explore monthly price trends",
    text: "Search Statistics Canada prices by product and region. View the monthly chart or table and switch units to compare the same amount.",
    href: "/trends",
    action: "Explore price trends",
  },
  {
    title: "Adjust item details",
    text: "Open an offer and choose Edit item to correct its name, description, price, category or package size. You can also choose the price reference used for its comparison.",
    href: "/?period=current",
    action: "Find an item",
  },
  {
    title: "Use your own reference prices",
    text: "Keep a library of average prices you enter yourself. Choose one on an offer when you want to compare it with your own estimate.",
    href: "/references",
    action: "Manage custom references",
  },
  {
    title: "Download new flyers",
    text: "Save your postal code in Settings, then check available stores and flyers. Choose which flyers to download before fetching products; your choices are remembered by area. Flyers & analysis shows progress, stored flyers and monthly price data.",
    href: "/data#update",
    action: "Open flyers & analysis",
  },
  {
    title: "Review offers with AI",
    text: "If AI analysis is set up on this server, use it to read flyer images and suggest product details and price references. Open an item to review the evidence and correct mistakes.",
    href: "/data#weekly-analysis-title",
    action: "View analysis options",
  },
  {
    title: "Back up your lists and settings",
    text: "Export your lists, filters and custom references from Your data. Restore an export to recover them or move them to another browser or device.",
    href: "/personal-data",
    action: "Open your data",
  },
];

export default function WelcomePage() {
  return (
    <main className="welcome-page">
      <section className="welcome-intro" aria-labelledby="welcome-title">
        <AppLogo />
        <p className="eyebrow">Grocery planning for Canada</p>
        <h1 id="welcome-title">Buy with a plan. Keep more.</h1>
        <p>Find flyer offers, compare unit prices and plan what you need.</p>
        <div className="actions">
          <Link className="btn btn--primary" href="/?period=current">
            Browse current flyers
          </Link>
          <Link className="btn" href="/?period=past">
            View previous flyers
          </Link>
        </div>
      </section>
      <section className="welcome-start" aria-labelledby="steps-title">
        <h2 id="steps-title">A simple grocery routine</h2>
        <p className="welcome-setup">
          New here? <Link href="/settings">Set your postal code</Link> and{" "}
          <Link href="/data#update">download nearby flyers</Link>.
        </p>
        <ol className="welcome-steps">
          <li>
            <Illustration name="flyers" loading="eager" />
            <h3>Find current offers</h3>
            <p>
              Search flyers by product, store or category. Save the offers that
              fit your plan.
            </p>
            <div className="welcome-task-actions">
              <Link href="/?period=current">Browse flyers →</Link>
            </div>
          </li>
          <li>
            <Illustration name="compare" />
            <h3>Compare prices</h3>
            <p>
              Compare the same amount across stores. Open an offer for its
              quantity, price reference and history.
            </p>
            <div className="welcome-task-actions">
              <Link href="/trends">Explore price trends →</Link>
            </div>
          </li>
          <li>
            <Illustration name="watchlist" />
            <h3>Keep a grocery watchlist</h3>
            <p>
              Save offers or type groceries. Set quantities, group your staples
              and check off what you buy.
            </p>
            <div className="welcome-task-actions">
              <Link href="/plan">Open watchlist →</Link>
            </div>
          </li>
        </ol>
      </section>
      <details className="welcome-tools quiet-details">
        <summary className="disclosure-trigger">
          <DisclosureTitle>More tools &amp; features</DisclosureTitle>
        </summary>
        <ul className="welcome-features">
          {features.map((feature) => (
            <li key={feature.title}>
              <h3>{feature.title}</h3>
              <p>{feature.text}</p>
              <Link href={feature.href}>{feature.action} →</Link>
            </li>
          ))}
        </ul>
      </details>
      <section className="panel welcome-notes" aria-labelledby="notes-title">
        <h2 id="notes-title">Good to know</h2>
        <details className="quiet-details">
          <summary className="disclosure-trigger">
            <DisclosureTitle>How do saves and backups work?</DisclosureTitle>
          </summary>
          <p>
            Your lists and settings save automatically on this server. A check
            icon beside the Batchwise logo confirms a completed save. If a save
            fails, the app shows an error with options to retry or export your
            changes. Wait for saving to finish before closing the tab.
          </p>
          <p>
            Keep this site’s cookies to access your saved lists. There is no
            sign-in, and devices do not sync automatically. Use{" "}
            <Link href="/personal-data">Your data</Link> to export a backup or
            restore one in another browser.
          </p>
        </details>
        <details className="quiet-details">
          <summary className="disclosure-trigger">
            <DisclosureTitle>What do price comparisons mean?</DisclosureTitle>
          </summary>
          <p>
            Statistics Canada averages include sales and promotions. The chart
            shows published monthly averages. It does not show a store’s past
            flyer prices. Each comparison gives its region, month and price
            basis. A lower price does not guarantee savings on your shopping.
          </p>
        </details>
        <details className="quiet-details">
          <summary className="disclosure-trigger">
            <DisclosureTitle>
              What is included in flyer history?
            </DisclosureTitle>
          </summary>
          <p>
            Previous flyers shows stored offers that have ended. Weeks run from
            Thursday to Wednesday in Eastern time. An offer that spans several
            weeks can appear in each one. Deleted or overwritten offers are no
            longer available here.
          </p>
        </details>
        <details className="quiet-details">
          <summary className="disclosure-trigger">
            <DisclosureTitle>Who sees my item changes?</DisclosureTitle>
          </summary>
          <p>
            Product details, price and category corrections, and references
            selected for a product listing are shared with other shoppers.
            Editing may require access from the person running this app. Your
            lists and custom reference library stay private to your browser
            profile.
          </p>
        </details>
        <details className="quiet-details">
          <summary className="disclosure-trigger">
            <DisclosureTitle>How do I get new flyers?</DisclosureTitle>
          </summary>
          <p>
            Open <Link href="/data#update">Flyers &amp; analysis</Link> and
            choose Fetch Flyers. Enter your postal code, select stores and
            flyers, then review and fetch your selection. The Check prices
            action in Watchlist searches offers already loaded in the app. It
            does not download new flyers.
          </p>
        </details>
      </section>
    </main>
  );
}
