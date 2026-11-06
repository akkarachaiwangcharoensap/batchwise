"use client";

import Link from "next/link";
import BenchmarkBadge from "./BenchmarkBadge";
import { money, savings, thumbSrc, unitPriceText } from "@/lib/format";
import type { FlyerItem } from "@/lib/types";
import { FROM_LIST_FLAG } from "./BackLink";
import PriceTag from "./PriceTag";
import Tags from "./Tags";
import Thumb from "./Thumb";

export default function ItemTile({
  item,
  postal = "",
}: {
  item: FlyerItem;
  postal?: string;
}) {
  const unit = unitPriceText(item);
  const save = savings(item);
  const src = thumbSrc(item);

  return (
    <article className="tile">
      <div className="tile__media">
        <Thumb
          key={src ?? "none"}
          src={src}
          category={item.category}
          name={item.name}
        />
      </div>
      <div className="tile__body">
        <p className="tile__store">{item.merchant}</p>
        <h3 className="tile__name">
          <Link
            href={`/item/${item.item_id}${postal ? `?postal=${encodeURIComponent(postal)}` : ""}`}
            prefetch={false}
            className="tile__link"
            onClick={() => {
              try {
                sessionStorage.setItem(FROM_LIST_FLAG, "1");
              } catch {
                /* storage blocked; the back link just falls back to "/" */
              }
            }}
          >
            {item.name}
          </Link>
        </h3>
        <Tags item={item} />
        <BenchmarkBadge benchmark={item.benchmark} />
        <div className="tile__price">
          <PriceTag item={item} />
          {save ? <p className="tile__save">Save {money(save)}</p> : null}
          {unit ? (
            <p className="tile__unit" title={item.calc_basis ?? undefined}>
              about {unit} <span>(calculated)</span>
            </p>
          ) : null}
        </div>
      </div>
    </article>
  );
}
