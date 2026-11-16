"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { choiceKey, loadChoice } from "@/lib/benchmark-display";
import type { PersonalChoice } from "@/lib/benchmark-display";
import BenchmarkBadge from "./BenchmarkBadge";
import { useCustomReferences } from "./CustomReferences";
import { CUSTOM_PREFIX } from "@/lib/custom-references";
import { customComparison } from "@/lib/custom-comparison";
import {
  itemName,
  money,
  savings,
  thumbSrc,
  unitPriceText,
} from "@/lib/format";
import type { FlyerItem } from "@/lib/types";
import { FROM_LIST_FLAG } from "./BackLink";
import LocalDate from "./LocalDate";
import PriceTag from "./PriceTag";
import Tags from "./Tags";
import Thumb from "./Thumb";
import PlannerActions from "./PlannerActions";

export default function ItemTile({
  item,
  postal = "",
  referenceProvince = "",
  sourceGeneration = "",
  archived = false,
  showDates = false,
}: {
  item: FlyerItem;
  postal?: string;
  referenceProvince?: string;
  sourceGeneration?: string;
  archived?: boolean;
  showDates?: boolean;
}) {
  const itemQuery = new URLSearchParams();
  if (postal) itemQuery.set("postal", postal);
  if (referenceProvince) itemQuery.set("province", referenceProvince);
  const key = choiceKey(item);
  const { references } = useCustomReferences();
  const [choice, setChoice] = useState<PersonalChoice | null>(null);
  useEffect(() => {
    const update = () => setChoice(loadChoice(key));
    update();
    window.addEventListener("flyer:benchmark-choice", update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener("flyer:benchmark-choice", update);
      window.removeEventListener("storage", update);
    };
  }, [key]);
  const benchmark = choice
    ? choice.productId.startsWith(CUSTOM_PREFIX)
      ? customComparison(
          item,
          choice,
          references.find((r) => r.id === choice.productId),
        )
      : !choice.productId
        ? null
        : choice.generation === sourceGeneration &&
            (!choice.benchmark ||
              choice.benchmark.requested_scope ===
                item.benchmark?.requested_scope)
          ? choice.benchmark
          : null
    : item.benchmark;
  const unit = unitPriceText({ ...item, benchmark });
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
        {archived || (showDates && item.offer_status === "ended") ? (
          <p className="tile__past">
            Past price · Ended{" "}
            <LocalDate iso={item.valid_to} year timeZone="America/Toronto" />
          </p>
        ) : showDates ? (
          <p className="tile__dates">
            {item.offer_status === "upcoming" ? (
              <>
                Starts{" "}
                <LocalDate
                  iso={item.valid_from}
                  year
                  timeZone="America/Toronto"
                />
              </>
            ) : item.valid_to ? (
              <>
                Valid until{" "}
                <LocalDate
                  iso={item.valid_to}
                  year
                  timeZone="America/Toronto"
                />
              </>
            ) : item.valid_from ? (
              <>
                From{" "}
                <LocalDate
                  iso={item.valid_from}
                  year
                  timeZone="America/Toronto"
                />{" "}
                · No end date stated
              </>
            ) : (
              "Offer dates unavailable"
            )}
            {item.offer_status === "upcoming" && item.valid_to ? (
              <>
                {" "}
                · Ends{" "}
                <LocalDate
                  iso={item.valid_to}
                  year
                  timeZone="America/Toronto"
                />
              </>
            ) : null}
          </p>
        ) : null}
        <h3 className="tile__name">
          <Link
            href={`/item/${item.item_id}${itemQuery.size ? `?${itemQuery}` : ""}`}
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
            {itemName(item)}
          </Link>
        </h3>
        <Tags item={item} />
        <BenchmarkBadge benchmark={benchmark} />
        <div className="tile__price">
          <PriceTag item={item} />
          {save ? <p className="tile__save">Save {money(save)}</p> : null}
          {unit ? (
            <p className="tile__unit" title={item.calc_basis ?? undefined}>
              about {unit} <span>(calculated)</span>
            </p>
          ) : null}
        </div>
        <PlannerActions item={item} />
      </div>
    </article>
  );
}
