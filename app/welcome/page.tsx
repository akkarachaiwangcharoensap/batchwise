import type { Metadata } from "next";
import Link from "next/link";
import AppLogo from "@/components/AppLogo";

export const metadata: Metadata = {
  title: "How it works",
  description:
    "Find grocery offers, build a reusable watchlist and check prices before you shop.",
};

const steps = [
  {
    title: "Set your location",
    text: "In Settings, enter your Canadian postal code and choose Save location & refresh. When the update finishes, Browse shows the available flyers.",
    href: "/settings",
    action: "Set location",
  },
  {
    title: "Find an offer",
    text: "Browse by store or category. Use Filter flyer products to narrow the grid, or Search products to open a specific item. Open an item to see its size, dates and price comparison.",
    href: "/",
    action: "Browse flyers",
  },
  {
    title: "Save your groceries",
    text: "Use the bookmark on an offer to save it. Choose a group if you have more than one, or add a grocery directly in Watchlist, even if it has no current deal.",
    href: "/plan",
    action: "Open watchlist",
  },
  {
    title: "Check prices before you shop",
    text: "Set quantities and check off purchases in Watchlist. Check prices looks for offers in the flyers already loaded. To download new flyers, use Settings. Expired deals stay saved and are labelled.",
    href: "/plan",
    action: "Check your list",
  },
];

export default function WelcomePage() {
  return (
    <main className="welcome-page">
      <section className="welcome-intro" aria-labelledby="welcome-title">
        <AppLogo />
        <h1 id="welcome-title">Plan your next grocery shop.</h1>
        <p>
          Find flyer offers, keep a list of what you need, and check prices
          before you head out.
        </p>
        <div className="actions">
          <Link className="btn btn--primary" href="/">
            Browse flyers
          </Link>
          <Link className="btn" href="/plan">
            Open watchlist
          </Link>
        </div>
      </section>
      <section aria-labelledby="steps-title">
        <h2 id="steps-title">How it works</h2>
        <ol className="welcome-steps">
          {steps.map((step) => (
            <li className="panel" key={step.title}>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
              <Link href={step.href}>{step.action} →</Link>
            </li>
          ))}
        </ol>
      </section>
      <section className="panel welcome-notes" aria-labelledby="notes-title">
        <h2 id="notes-title">A few things to know</h2>
        <details className="quiet-details">
          <summary>Where is my list saved?</summary>
          <p>
            Your watchlist and comparison preferences are saved in this browser.
            They do not sync between devices. Clearing browser data removes
            them.
          </p>
        </details>
        <details className="quiet-details">
          <summary>What do price comparisons mean?</summary>
          <p>
            Statistics Canada monthly averages give historical context, not a
            current store offer. Each comparison shows its month, region and
            calculation. Check the brand, size and offer conditions before
            buying.
          </p>
        </details>
        <details className="quiet-details">
          <summary>Can I correct an item?</summary>
          <p>
            Open the product and choose Edit item. Price and category
            corrections are shared and require editing access. Quantity and
            reference preferences stay on your device.
          </p>
        </details>
      </section>
    </main>
  );
}
