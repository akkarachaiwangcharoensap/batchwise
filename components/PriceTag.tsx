import { money } from "@/lib/format";
import type { FlyerItem } from "@/lib/types";

const BARE_UNIT = /^(?:lbs?|kg|g|100\s?g|ml|l|ea|each|pk)$/i;

/** The price as the flyer gives it: any "2/" prefix and "lb" suffix are kept, bare units get a slash. */
export default function PriceTag({
  item,
  size = "md",
}: {
  item: FlyerItem;
  size?: "md" | "lg";
}) {
  const { price, pre_price_text: pre, post_price_text: post } = item;

  if (price == null) {
    return (
      <span className={`price price--text price--${size}`}>
        {item.sale_story ?? "See flyer for price"}
      </span>
    );
  }

  const cents = Math.round(price * 100);
  const amount = cents < 100 ? `${cents}¢` : money(price);
  const unit = post
    ? post.startsWith("/")
      ? post
      : BARE_UNIT.test(post.trim())
        ? `/${post.trim()}`
        : ` ${post}`
    : null;

  return (
    <span className={`price price--${size}`}>
      <span className="sr-only">{item.price_display ?? amount}</span>
      <span aria-hidden="true">
        {pre ? <span className="price__pre">{pre}</span> : null}
        <span className="price__amount">{amount}</span>
        {unit ? <span className="price__unit">{unit}</span> : null}
      </span>
      {item.price_basis === "manual" && (
        <small className="price__manual">Manual price</small>
      )}
      {item.price_basis === "analysis" && (
        <small className="price__manual">Price from analysis</small>
      )}
    </span>
  );
}
