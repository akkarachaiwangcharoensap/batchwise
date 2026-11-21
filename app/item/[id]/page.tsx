import DisclosureTitle from "@/components/DisclosureTitle";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import BenchmarkLookup from "@/components/BenchmarkLookup";

import BackLink from "@/components/BackLink";
import LocalDate from "@/components/LocalDate";
import PriceTag from "@/components/PriceTag";
import PriceEditor from "@/components/PriceEditor";
import { ItemEditLink } from "@/components/ItemEditor";
import Tags from "@/components/Tags";
import ExtractionBadge from "@/components/ExtractionBadge";
import ItemExtractionHistory from "@/components/ItemExtractionHistory";
import ItemPageTabs from "@/components/ItemPageTabs";
import ProductHistory from "@/components/ProductHistory";
import Thumb from "@/components/Thumb";
import PlannerActions from "@/components/PlannerActions";
import { storedQuantityProblem } from "@/lib/benchmark-display";
import { categoryLabel } from "@/lib/categories";
import { DbUnavailable } from "@/lib/db";
import { refreshMode } from "@/lib/datasets/security";
import {
  BASIS_TEXT,
  itemName,
  money,
  savings,
  storageLabel,
  thumbSrc,
  unitPriceText,
} from "@/lib/format";
import { findSimilar, getItem } from "@/lib/query";
import type { FlyerItem, ItemDetail } from "@/lib/types";

export const dynamic = "force-dynamic";

type Params = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ postal?: string; province?: string; tab?: string }>;
};

function load(
  id: string,
  postal = "",
  province = "",
): { item: ItemDetail | null; error?: DbUnavailable } {
  const n = Number(id);
  if (!Number.isInteger(n) || n < 1) return { item: null };
  try {
    return { item: getItem(n, postal, province) };
  } catch (e) {
    if (e instanceof DbUnavailable) return { item: null, error: e };
    throw e;
  }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { item } = load((await params).id);
  return {
    title: item ? `${itemName(item)} at ${item.merchant}` : "Flyer item",
  };
}

function compareLabel(mine: ItemDetail, other: FlyerItem): string | null {
  if (
    storedQuantityProblem(mine) ||
    storedQuantityProblem(other) ||
    mine.calc_unit_price == null ||
    other.calc_unit_price == null ||
    mine.calc_unit !== other.calc_unit
  )
    return null;
  const pct = Math.round(
    ((other.calc_unit_price - mine.calc_unit_price) / mine.calc_unit_price) *
      100,
  );
  if (pct === 0) return "Same price";
  return pct > 0 ? `${pct}% more` : `${Math.abs(pct)}% less`;
}

export default async function ItemPage({ params, searchParams }: Params) {
  const { postal, province, tab } = await searchParams;
  const { item, error } = load((await params).id, postal ?? "", province ?? "");

  if (error) {
    return (
      <>
        <main className="detail">
          <BackLink />
          <div className="state" role="alert">
            <h2>Can’t show this item</h2>
            <p>{error.message}</p>
            <p>{error.hint}</p>
          </div>
        </main>
      </>
    );
  }
  if (!item) notFound();

  const similar = findSimilar(item, 10, postal ?? "", province ?? "");
  const otherQuery = new URLSearchParams();
  if (postal) otherQuery.set("postal", postal);
  if (province) otherQuery.set("province", province);
  const storage = storageLabel(item);
  const unit = unitPriceText(item);
  const save = savings(item);
  const src = thumbSrc(item);
  const mode = refreshMode();
  const categoryBasis =
    item.category_basis && item.category !== "uncategorized"
      ? `based on ${BASIS_TEXT[item.category_basis] ?? item.category_basis}`
      : "because nothing in the flyer pointed to a category";

  return (
    <>
      <main className="detail">
        <BackLink />
        <ItemPageTabs
          key={item.item_id}
          initialTab={tab}
          analysis={
            <ItemExtractionHistory
              key={item.category_key}
              item={item}
              postal={postal ?? ""}
              province={province ?? ""}
            />
          }
          history={<ProductHistory item={item} mode={mode} />}
          overview={
            <>
              <div className="detail__grid">
                <div className="detail__media">
                  <Thumb
                    key={src ?? "none"}
                    src={src}
                    category={item.category}
                    name={item.name}
                    alt={itemName(item)}
                  />
                </div>

                <div className="detail__info">
                  <p className="eyebrow">{item.merchant}</p>
                  <h1>{itemName(item)}</h1>
                  {item.brand ? (
                    <p className="detail__brand">{item.brand}</p>
                  ) : null}
                  <Tags item={item} />
                  <ExtractionBadge item={item} />

                  <div className="detail__price">
                    <PriceTag item={item} size="lg" />
                    {item.original_price != null && save ? (
                      <p className="detail__was">
                        <s>{money(item.original_price)}</s>{" "}
                        <span className="save">Save {money(save)}</span>
                      </p>
                    ) : null}
                    {unit ? (
                      <p className="detail__unit">
                        About {unit} <span>(calculated)</span>
                      </p>
                    ) : null}
                  </div>

                  {!item.is_current ? (
                    <p className="notice" role="status">
                      {item.valid_from &&
                      Date.parse(item.valid_from) > Date.now() ? (
                        <>
                          This flyer starts on{" "}
                          <LocalDate iso={item.valid_from} />. This price is not
                          active yet.
                        </>
                      ) : (
                        "This flyer is no longer valid, so the price may have changed."
                      )}
                    </p>
                  ) : null}
                  {item.product_correction?.quantity && (
                    <p className="fineprint">
                      {item.product_correction.quantity.mode === "rate"
                        ? "Advertised rate per "
                        : "Package size "}
                      {item.product_correction.quantity.text}
                      {" · "}
                      {item.product_correction.manual_fields.includes(
                        "quantity",
                      )
                        ? "Edited"
                        : "From flyer analysis"}
                    </p>
                  )}

                  <p className="detail__valid">
                    {item.valid_from || item.valid_to ? (
                      <>
                        Valid <LocalDate iso={item.valid_from} />
                        {item.valid_from && item.valid_to ? " to " : ""}
                        <LocalDate iso={item.valid_to} />
                      </>
                    ) : (
                      "Valid dates not given"
                    )}
                  </p>

                  <div className="item-primary-actions">
                    <PlannerActions item={item} showLabel />
                    <ItemEditLink tab="price">
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        aria-hidden="true"
                      >
                        <path
                          d="m14 6 4 4M4 20l4-.8L20 7l-4-4L4.8 15.9 4 20Z"
                          strokeLinejoin="round"
                        />
                      </svg>
                      Edit item
                    </ItemEditLink>
                    {item.price_basis === "manual" && (
                      <PriceEditor
                        key={`${item.item_id}:${item.price}`}
                        item={item}
                        resetOnly
                      />
                    )}
                  </div>

                  <details className="detail__source quiet-details">
                    <summary className="disclosure-trigger">
                      <DisclosureTitle>View original flyer</DisclosureTitle>
                    </summary>
                    <div className="actions">
                      {item.item_url ? (
                        <a
                          className="btn btn--primary"
                          href={item.item_url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          View on Flipp
                        </a>
                      ) : null}
                      {item.flyer_url ? (
                        <a
                          className="btn"
                          href={item.flyer_url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Open the whole flyer
                        </a>
                      ) : null}
                    </div>
                    {item.link_source === "constructed" ? (
                      <p className="fineprint">
                        Links open on Flipp; availability may vary.
                      </p>
                    ) : null}
                  </details>
                </div>
              </div>

              <BenchmarkLookup
                key={item.item_id}
                item={item}
                postal={postal ?? ""}
                referenceProvince={province ?? ""}
                writeMode={mode}
              />

              {item.description ? (
                <details className="panel quiet-details">
                  <summary className="disclosure-trigger">
                    <DisclosureTitle>Flyer description</DisclosureTitle>
                  </summary>
                  <p className="prose whitespace-pre-line wrap-anywhere">
                    {item.description}
                  </p>
                  {item.sale_story ? (
                    <p className="prose">{item.sale_story}</p>
                  ) : null}
                </details>
              ) : null}

              <details className="panel quiet-details">
                <summary className="disclosure-trigger">
                  <DisclosureTitle>
                    Product labels & source details
                  </DisclosureTitle>
                </summary>
                <dl className="facts">
                  <dt>Category in the flyer data</dt>
                  <dd>{item.source_category ?? "None supplied"}</dd>

                  <dt>Our category</dt>
                  <dd>
                    {item.category_basis === "manual" ? (
                      <>
                        Shared override: {categoryLabel(item.category)}.
                        Automatic suggestion:{" "}
                        {categoryLabel(
                          item.suggested_category ?? "uncategorized",
                        )}
                        . Original inference evidence:{" "}
                      </>
                    ) : (
                      <>
                        {categoryLabel(item.category)}, {categoryBasis}
                      </>
                    )}
                    {item.category_rule &&
                    item.category_basis !== "source_category"
                      ? ` (matched “${item.category_rule}”)`
                      : ""}
                    {item.category_confidence
                      ? `. Confidence: ${item.category_confidence}.`
                      : "."}
                    {item.category_note ? ` ${item.category_note}.` : ""}
                  </dd>

                  <dt>Freshness</dt>
                  <dd>
                    {storage.text}
                    {item.storage_basis === "explicit"
                      ? ". The flyer says so."
                      : null}
                    {item.storage_basis === "inferred"
                      ? ". Inferred from the kind of product."
                      : null}
                    {item.storage_basis === "assumed"
                      ? ". The flyer doesn’t say, so this is an assumption."
                      : null}
                    {item.storage_basis === "none"
                      ? ". Nothing in the flyer says how it’s kept."
                      : null}
                  </dd>

                  <dt>Unit price</dt>
                  <dd>
                    {item.calc_basis
                      ? `Calculated: ${item.calc_basis}.`
                      : "Not calculated. No weight, volume or count was found."}
                  </dd>
                </dl>
              </details>

              <details className="panel quiet-details">
                <summary className="disclosure-trigger">
                  <DisclosureTitle>
                    Other flyer prices
                    {similar.length ? ` (${similar.length})` : ""}
                  </DisclosureTitle>
                </summary>
                {similar.length === 0 ? (
                  <p className="muted">
                    No matching{" "}
                    {storage.text.toLowerCase().includes("frozen")
                      ? "frozen "
                      : ""}
                    item turned up in the other current flyers.
                  </p>
                ) : (
                  <>
                    <ul className="compare">
                      <li className="compare__row compare__row--me">
                        <span className="compare__store">{item.merchant}</span>
                        <span className="compare__name">This item</span>
                        <span className="compare__price">
                          {item.price_display ??
                            (item.price != null ? money(item.price) : "–")}
                        </span>
                        <span className="compare__unit">{unit ?? "–"}</span>
                        <span className="compare__diff" />
                      </li>
                      {similar.map((o) => {
                        const diff = compareLabel(item, o);
                        const oUnit = unitPriceText({
                          ...o,
                          benchmark: item.benchmark,
                        });
                        return (
                          <li key={o.item_id}>
                            <Link
                              href={`/item/${o.item_id}${otherQuery.size ? `?${otherQuery}` : ""}`}
                              className="compare__row"
                              prefetch={false}
                            >
                              <span className="compare__store">
                                {o.merchant}
                              </span>
                              <span className="compare__name">
                                {itemName(o)}
                              </span>
                              <span className="compare__price">
                                {o.price_display ??
                                  (o.price != null ? money(o.price) : "–")}
                              </span>
                              <span className="compare__unit">
                                {oUnit ?? "–"}
                              </span>
                              <span
                                className={`compare__diff${diff?.endsWith("less") ? " is-less" : ""}`}
                              >
                                {diff ?? ""}
                              </span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                    <p className="fineprint">
                      Prices are shown as each flyer states them, so compare the
                      unit price column. Matched by product name, with the same
                      freshness and unit basis. Always check the size and brand
                      before deciding.
                    </p>
                  </>
                )}
              </details>
            </>
          }
        />
      </main>
    </>
  );
}
