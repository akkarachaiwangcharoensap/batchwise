import DisclosureTitle from "@/components/DisclosureTitle";
import type { Metadata } from "next";
import Link from "next/link";
import AppLogo from "@/components/AppLogo";

export const metadata: Metadata = {
  title: "How it works",
  description:
    "Browse grocery flyers, revisit past weeks, compare prices and keep a shopping watchlist.",
};

const features = [
  {
    title: "Find current offers",
    text: "Search products, filter by store or category, and sort by price or unit price.",
    href: "/?period=current",
    action: "Browse flyers",
  },
  {
    title: "Revisit past weeks",
    text: "Choose a saved week to see its past offers. Move between weeks without losing your filters.",
    href: "/?period=past",
    action: "View flyer history",
  },
  {
    title: "Compare prices",
    text: "Search Statistics Canada monthly averages by product and region, or open a flyer item to compare its unit price.",
    href: "/trends",
    action: "Explore price trends",
  },
  {
    title: "Keep a grocery watchlist",
    text: "Save offers or add groceries. Organize groups, set quantities, check prices and tick off purchases.",
    href: "/plan",
    action: "Open watchlist",
  },
  {
    title: "Adjust item details",
    text: "Use Edit item on a product to correct its price or category, or adjust its size and comparison reference.",
    href: "/?period=current",
    action: "Find an item",
  },
  {
    title: "Keep your data up to date",
    text: "Download nearby flyers, optionally analyze active offers, and review stored datasets in Flyers & analysis. Your data keeps personal references and backups together.",
    href: "/data",
    action: "Open flyers & analysis",
  },
];

export default function WelcomePage() {
  return (
    <main className="welcome-page">
      <section className="welcome-intro" aria-labelledby="welcome-title">
        <AppLogo />
        <h1 id="welcome-title">Find offers. Plan your grocery shop.</h1>
        <p>
          Browse local flyers, compare prices and keep track of what you need.
        </p>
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
        <h2 id="steps-title">Get started</h2>
        <ol className="welcome-steps">
          <li>
            <h3>Set your location</h3>
            <p>
              Enter your postal code in <Link href="/settings">Settings</Link>{" "}
              and save it. Then <Link href="/data#update">refresh flyers</Link>.
            </p>
          </li>
          <li>
            <h3>Find an offer</h3>
            <p>
              <Link href="/?period=current">Browse flyers</Link>, search for a
              product and open it for price details.
            </p>
          </li>
          <li>
            <h3>Save what you need</h3>
            <p>
              Tap the bookmark to add an offer to your{" "}
              <Link href="/plan">Watchlist</Link>.
            </p>
          </li>
        </ol>
      </section>
      <section aria-labelledby="features-title">
        <h2 id="features-title">What you can do</h2>
        <ul className="welcome-features">
          {features.map((feature) => (
            <li key={feature.title}>
              <h3>{feature.title}</h3>
              <p>{feature.text}</p>
              <Link href={feature.href}>{feature.action} →</Link>
            </li>
          ))}
        </ul>
      </section>
      <section className="panel welcome-notes" aria-labelledby="notes-title">
        <h2 id="notes-title">Good to know</h2>
        <details className="quiet-details">
          <summary className="disclosure-trigger">
            <DisclosureTitle>Where is my list saved?</DisclosureTitle>
          </summary>
          <p>
            Your watchlist and comparison preferences are saved in a database on
            this server. Keep this site’s profile cookie to retain access.
            Profiles do not sync between devices.
          </p>
        </details>
        <details className="quiet-details">
          <summary className="disclosure-trigger">
            <DisclosureTitle>What do price comparisons mean?</DisclosureTitle>
          </summary>
          <p>
            Statistics Canada averages include sales and promotions. The chart
            shows monthly averages, not a store’s past flyer prices. Differences
            are calculated comparisons, not guaranteed savings.
          </p>
        </details>
        <details className="quiet-details">
          <summary className="disclosure-trigger">
            <DisclosureTitle>
              What is included in flyer history?
            </DisclosureTitle>
          </summary>
          <p>
            History shows retained offers that have ended, grouped into
            Thursday–Wednesday weeks in Eastern time. Longer offers can appear
            in several weeks. Deleted or overwritten data cannot be recovered
            here.
          </p>
        </details>
        <details className="quiet-details">
          <summary className="disclosure-trigger">
            <DisclosureTitle>Who sees my item changes?</DisclosureTitle>
          </summary>
          <p>
            Price and category corrections apply to the listing for everyone and
            require editing access. Quantity and comparison choices stay in your
            personal database profile.
          </p>
        </details>
        <details className="quiet-details">
          <summary className="disclosure-trigger">
            <DisclosureTitle>How do I get new flyers?</DisclosureTitle>
          </summary>
          <p>
            Use Flyers &amp; analysis to refresh flyers. Check prices in
            Watchlist looks through flyers already loaded in the app.
          </p>
        </details>
      </section>
    </main>
  );
}
