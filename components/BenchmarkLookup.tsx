"use client";
import DisclosureTitle from "@/components/DisclosureTitle";
import Link from "next/link";

import { useSyncExternalStore } from "react";
import {
  readUserValue,
  writeUserValue,
  subscribeUserData,
  userDataStatus,
  serverUserDataStatus,
} from "@/lib/user-data/client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import {
  choiceKey,
  displayedPrice,
  choicePricingMode,
  resolveFlyerPrice,
  initialPriceUnit,
  loadChoice,
  matchKind,
  QUANTITY_UNITS,
  saveChoice,
  seriesBasis,
  massDisplayBasis,
  convertMassPrice,
  storedQuantityProblem,
  type PricingMode,
  type PersonalChoice,
} from "@/lib/benchmark-display";
import {
  PROVINCE_PREF,
  referenceArea,
  referenceMonth,
} from "@/lib/reference-geography";
import type {
  BenchmarkLookup as Lookup,
  BenchmarkProduct,
  ItemDetail,
} from "@/lib/types";
import ProvinceSelect from "./ProvinceSelect";
import ReferenceTrend from "./ReferenceTrend";
import ItemEditor, { ItemEditLink, ItemEditorPanel } from "./ItemEditor";
import PriceEditor from "./PriceEditor";
import CategoryEditor from "./CategoryEditor";
import ReferenceSelection from "./ReferenceSelection";
import { useCustomReferences } from "./CustomReferences";
import { CUSTOM_PREFIX } from "@/lib/custom-references";
import { customLookup } from "@/lib/custom-comparison";
import SaveFeedback from "./SaveFeedback";
import { money } from "@/lib/format";
import { referenceComparison } from "@/lib/reference-comparison";
import { analyzedCustomMatch } from "@/lib/analyzed-reference";
const UNIT_LABELS: Record<keyof typeof QUANTITY_UNITS, string> = {
  kg: "Kilogram (kg)",
  g: "Gram (g)",
  "100g": "100 grams (100 g)",
  lb: "Pound (lb)",
  L: "Litre (L)",
  mL: "Millilitre (mL)",
  "100mL": "100 millilitres (100 mL)",
  each: "Item",
  dozen: "Dozen",
};
export default function BenchmarkLookup({
  item,
  postal,
  referenceProvince = "",
}: {
  item: ItemDetail;
  postal: string;
  referenceProvince?: string;
}) {
  const key = choiceKey(item);
  const saveStatus = useSyncExternalStore(
    subscribeUserData,
    userDataStatus,
    serverUserDataStatus,
  );
  const router = useRouter();
  const params = useSearchParams();
  const pathname = usePathname();
  const [product, setProduct] = useState(item.benchmark?.product_id ?? "");
  const [area, setArea] = useState(referenceArea(referenceProvince));
  const [kind, setKind] = useState<"exact" | "approximate">(
    item.benchmark ? matchKind(item.benchmark) : "approximate",
  );
  const [quantity, setQuantity] = useState("");
  const [quantityUnit, setQuantityUnit] = useState(() =>
    initialPriceUnit(item),
  );
  const defaultMode = (): PricingMode =>
    storedQuantityProblem(item) ? "rate" : "stored";
  const [pricingMode, setPricingMode] = useState<PricingMode>(defaultMode);
  const [massUnit, setMassUnit] = useState<"series" | "kg" | "lb">("series");
  const [sourceLookup, setLookup] = useState<Lookup | null>(null);
  const { references: customReferences } = useCustomReferences();
  const automaticMatch = analyzedCustomMatch(item, customReferences);
  const automaticCustom = automaticMatch?.reference;
  const defaultProduct =
    automaticCustom?.id ?? item.benchmark?.product_id ?? "";
  const customMode = product.startsWith(CUSTOM_PREFIX);
  const customReference = customReferences.find((r) => r.id === product);
  const localLookup = useMemo(
    () => ({
      ...customLookup(customReference),
      conditional:
        /\b(?:members?|limit|when you buy|minimum|must buy)\b|\d\s*(?:\/|for)\s*\$/i.test(
          [
            item.name,
            item.description,
            item.sale_story,
            item.pre_price_text,
            item.post_price_text,
          ].join(" "),
        ),
    }),
    [customReference, item],
  );
  const lookup = customMode ? localLookup : sourceLookup;
  const [catalog, setCatalog] = useState<BenchmarkProduct[]>([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [restored, setRestored] = useState(false);
  const [automaticSelection, setAutomaticSelection] = useState(true);
  const savedChoice = useSyncExternalStore(
    subscribeUserData,
    () => readUserValue(key),
    () => null,
  );
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [searchOpen, setSearchOpen] = useState(true);
  const [pickerSource, setPickerSource] = useState<"statscan" | "custom">(
    "statscan",
  );
  const [customQuery, setCustomQuery] = useState("");
  const [customOpen, setCustomOpen] = useState(false);
  const [customActive, setCustomActive] = useState(0);
  const customSearchRef = useRef<HTMLInputElement>(null);
  const [assumed, setAssumed] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const pendingSave = useRef(false);
  const localWrite = useRef<{ key: string; raw: string | null } | null>(null);
  function persistChoice(value: PersonalChoice) {
    const previous = localWrite.current;
    localWrite.current = { key, raw: JSON.stringify(value) };
    const saved = saveChoice(key, value);
    if (!saved) localWrite.current = previous;
    return saved;
  }
  const priceEdited = useRef(false);
  function edited(price = true) {
    if (!price) setAutomaticSelection(false);
    pendingSave.current = true;
    priceEdited.current = price;
    setMessage("Saving changes…");
  }
  const changeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Our own autosave already reflects this form. Only restore initial/external changes.
    if (
      localWrite.current?.key === key &&
      localWrite.current.raw === savedChoice
    )
      return;
    localWrite.current = null;
    const saved = loadChoice(key);
    if (saved && saved.referenceMode !== "automatic") {
      setAutomaticSelection(false);
      setAssumed(
        saved.assumed ??
          !!saved.benchmark?.basis?.startsWith("Assumed per-unit basis"),
      );
      setProduct(saved.productId);
      setPickerSource(
        saved.productId.startsWith(CUSTOM_PREFIX) ? "custom" : "statscan",
      );
      setKind(saved.kind);
      setQuantity(saved.quantity);
      setQuantityUnit(saved.quantityUnit);
      setPricingMode(choicePricingMode(saved));
      // A null calculated price is a completed, not-comparable decision.
      // Only a missing comparison cache (e.g. after a price edit) needs rebuilding.
      pendingSave.current = !!saved.productId && saved.benchmark === null;
    } else {
      setAutomaticSelection(true);
      setAssumed(saved?.assumed ?? false);
      setProduct(defaultProduct);
      setPickerSource(automaticCustom ? "custom" : "statscan");
      setKind(item.benchmark ? matchKind(item.benchmark) : "approximate");
      setQuantity(saved?.quantity ?? "");
      setQuantityUnit(saved?.quantityUnit ?? initialPriceUnit(item));
      setPricingMode(
        saved
          ? choicePricingMode(saved)
          : automaticCustom
            ? "stored"
            : defaultMode(),
      );
      pendingSave.current =
        !!saved &&
        !!defaultProduct &&
        (saved.productId !== defaultProduct || saved.benchmark === null);
    }
    if (!referenceProvince) {
      try {
        setArea(referenceArea(readUserValue(PROVINCE_PREF) ?? ""));
      } catch {
        /* Browser storage may be unavailable. */
      }
    }
    setRestored(true);
  }, [key, savedChoice, defaultProduct]);
  useEffect(() => {
    if (referenceProvince) setArea(referenceArea(referenceProvince));
  }, [referenceProvince]);
  const reload = useCallback(() => setRevision((v) => v + 1), []);
  useEffect(() => {
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [reload]);
  useEffect(() => {
    if (!restored) return;
    const ac = new AbortController();
    if (customMode) {
      setLoading(false);
      setError("");
      setLookup(null);
      return () => ac.abort();
    }
    setLoading(true);
    setError("");
    setLookup(null);
    const qs = new URLSearchParams({ product: product || "none" });
    if (postal) qs.set("postal", postal);
    if (area) qs.set("province", area);
    fetch(`/api/items/${item.item_id}/benchmark?${qs}`, {
      cache: "no-store",
      signal: ac.signal,
    })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error);
        return body as Lookup;
      })
      .then((body) => {
        if (ac.signal.aborted) return;
        setLookup(body);
        setCatalog(body.products);
      })
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      })
      .finally(() => {
        if (!ac.signal.aborted) setLoading(false);
      });
    return () => ac.abort();
  }, [restored, key, item.item_id, product, postal, area, revision]);
  useEffect(() => {
    if (searchOpen) searchRef.current?.focus();
  }, [searchOpen]);
  useEffect(() => {
    if (!customMode || pickerSource !== "statscan") return;
    const ac = new AbortController();
    fetch(`/api/items/${item.item_id}/benchmark?product=none`, {
      cache: "no-store",
      signal: ac.signal,
    })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        return body as Lookup;
      })
      .then((body) => {
        if (!ac.signal.aborted) {
          setCatalog(body.products);
          setError("");
        }
      })
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      });
    return () => ac.abort();
  }, [customMode, pickerSource, item.item_id, revision]);
  const selected = lookup?.selected;
  useEffect(() => {
    if (quantity || !selected?.canonical_unit) return;
    const unit =
      QUANTITY_UNITS[quantityUnit as keyof typeof QUANTITY_UNITS]?.unit;
    if (unit !== selected.canonical_unit)
      setQuantityUnit(
        selected.canonical_unit === "per_100ml"
          ? "L"
          : selected.canonical_unit === "per_each"
            ? "each"
            : "lb",
      );
  }, [selected, quantity, quantityUnit]);
  const unitChanging =
    !!selected?.canonical_unit &&
    !quantity &&
    QUANTITY_UNITS[quantityUnit as keyof typeof QUANTITY_UNITS]?.unit !==
      selected.canonical_unit;
  const observation = lookup?.observation;
  const nativeBasis = selected
    ? seriesBasis(
        selected.canonical_unit,
        selected.unit_quantity,
        selected.source_unit,
      )
    : null;
  const basis = nativeBasis
    ? massDisplayBasis(massUnit, selected?.canonical_unit ?? null, nativeBasis)
    : null;
  const pricing = selected
    ? resolveFlyerPrice({
        item,
        quantity,
        quantityUnit,
        mode: pricingMode,
        canonicalUnit: selected.canonical_unit,
        safeStoredQuantity: customMode
          ? !storedQuantityProblem(item)
          : !!lookup?.safeStoredQuantity,
      })
    : null;
  const canonical = pricing?.price ?? null;
  const isAssumed = pricing?.from === "default" || assumed;
  const effectiveQuantity = pricing?.quantity ?? quantity;
  const effectiveUnit = pricing?.unit ?? quantityUnit;
  const editorPrice = canonical;
  const difference =
    canonical != null && observation
      ? canonical - observation.canonical_price
      : null;
  const pct =
    difference != null && observation
      ? (difference / observation.canonical_price) * 100
      : null;
  const enteredBasis = effectiveQuantity
    ? `$${item.price?.toFixed(2)} for ${effectiveQuantity} ${effectiveUnit}`
    : null;
  const statedPrice =
    item.price == null ? "the listed price" : `$${item.price.toFixed(2)}`;
  function changeArea(value: string) {
    setArea(value);
    pendingSave.current = !!loadChoice(key);
    try {
      if (value) writeUserValue(PROVINCE_PREF, value);
      else writeUserValue(PROVINCE_PREF, null);
    } catch {
      /* Browser storage may be unavailable. */
    }
    const next = new URLSearchParams(params.toString());
    if (value) next.set("province", value);
    else next.delete("province");
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, {
      scroll: false,
    });
  }
  function removeReference() {
    pendingSave.current = false;
    priceEdited.current = false;
    if (
      persistChoice({
        referenceMode: "manual",
        source: "none",
        productId: "",
        kind: "approximate",
        quantity,
        quantityUnit,
        generation: "",
        benchmark: null,
        pricingMode,
        assumed,
      })
    ) {
      setAutomaticSelection(false);
      setProduct("");
      setSearchOpen(false);
      setMessage("Reference cleared.");
    } else
      setMessage(
        "Could not remove reference. Your profile is unavailable or has conflicting changes.",
      );
  }
  function choose(id: string) {
    setAutomaticSelection(false);
    setProduct(id);
    setPickerSource(id.startsWith(CUSTOM_PREFIX) ? "custom" : "statscan");
    setKind(
      id === item.benchmark?.product_id && item.benchmark
        ? matchKind(item.benchmark)
        : "approximate",
    );
    setQuantity("");
    setAssumed(false);
    setPricingMode(defaultMode());
    setQuery("");
    setSearchOpen(false);
    requestAnimationFrame(() =>
      (id.startsWith(CUSTOM_PREFIX)
        ? customSearchRef
        : changeRef
      ).current?.focus(),
    );
    pendingSave.current = true;
    setRevision((v) => v + 1);
    setMessage("");
  }
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const customResults = customReferences
    .filter((r) =>
      r.name.toLowerCase().includes(customQuery.trim().toLowerCase()),
    )
    .slice(0, 8);
  const results = catalog
    .filter((p) =>
      terms.every((word) => p.original_label.toLowerCase().includes(word)),
    )
    .slice(0, 8);
  useEffect(() => {
    if (customOpen && customResults[customActive])
      document
        .getElementById(`custom-option-${customResults[customActive].id}`)
        ?.scrollIntoView({ block: "nearest" });
  }, [customActive, customQuery, customOpen]);
  useEffect(() => {
    if (searchOpen && results[active])
      document
        .getElementById(`series-${results[active].product_id}`)
        ?.scrollIntoView({ block: "nearest" });
  }, [active, query, searchOpen]);
  function confirm() {
    if (!lookup) return;
    if (!product) {
      const saved = persistChoice({
        ...(automaticSelection ? { referenceMode: "automatic" as const } : {}),
        productId: "",
        kind,
        quantity: effectiveQuantity,
        quantityUnit: effectiveUnit,
        generation: lookup.generation,
        benchmark: null,
        pricingMode,
      });
      setMessage(
        saved
          ? "Reference cleared."
          : "Changes could not be saved because your database profile is unavailable.",
      );
      return;
    }
    const benchmark = referenceComparison(item, lookup, {
      source: customMode ? "custom" : "statscan",
      kind,
      quantity: effectiveQuantity,
      quantityUnit: effectiveUnit,
      pricingMode,
      assumed: isAssumed,
    });
    setMessage(
      persistChoice({
        ...(automaticSelection ? { referenceMode: "automatic" as const } : {}),
        source: customMode ? "custom" : "statscan",
        productId: product,
        kind,
        quantity: effectiveQuantity,
        quantityUnit: effectiveUnit,
        generation: lookup.generation,
        benchmark,
        pricingMode,
        assumed: isAssumed,
      })
        ? "Reference updated."
        : "The mapping could not be saved because your database profile is unavailable.",
    );
  }
  useEffect(() => {
    if (
      pendingSave.current &&
      lookup &&
      !loading &&
      !unitChanging &&
      (!product || selected?.product_id === product)
    ) {
      if (
        priceEdited.current &&
        ((pricingMode === "package" &&
          (!quantity ||
            !Number.isFinite(Number(quantity)) ||
            Number(quantity) <= 0)) ||
          (product && canonical == null))
      ) {
        setMessage(
          "Not saved: enter a positive quantity and a compatible unit.",
        );
        return;
      }
      if (!priceEdited.current) {
        pendingSave.current = false;
        confirm();
        return;
      }
      const timer = setTimeout(() => {
        pendingSave.current = false;
        priceEdited.current = false;
        confirm();
      }, 450);
      return () => clearTimeout(timer);
    }
  }, [
    lookup,
    loading,
    product,
    quantity,
    quantityUnit,
    pricingMode,
    kind,
    unitChanging,
  ]);
  return (
    <section
      className="panel reference-context"
      aria-labelledby="reference-heading"
      aria-busy={loading}
    >
      <header className="reference-header">
        <div>
          <h2 id="reference-heading">How this price compares</h2>
        </div>
        <div
          className="reference-actions"
          role="group"
          aria-label="Reference actions"
        >
          <ItemEditLink
            className="reference-action reference-action--primary"
            tab="reference"
          >
            {product ? "Change reference" : "Choose reference"}
          </ItemEditLink>
          {product ? (
            <button
              className="reference-action reference-action--danger"
              type="button"
              onClick={removeReference}
            >
              Remove reference
            </button>
          ) : null}
        </div>
      </header>
      {automaticSelection && automaticCustom?.id === product && (
        <p className="fineprint">
          Automatically selected your matching Custom reference after analysis.
          No Statistics Canada product was matched. Check this personal estimate
          against the flyer. {automaticMatch?.note}
        </p>
      )}
      <ItemEditor>
        <ItemEditorPanel tab="price">
          <section
            className="item-editor__section"
            aria-label="Edit flyer price"
          >
            <h3>
              Flyer price <span>Shared</span>
            </h3>
            <p className="fineprint">
              Correct the price for this flyer listing.
            </p>
            <PriceEditor item={item} />
          </section>
          <section
            className="item-editor__section item-editor__section--wide quantity-adjustment"
            aria-label="Edit quantity and pricing basis"
          >
            <h3>
              Package size or price unit <span>Personal</span>
            </h3>{" "}
            <fieldset className="flyer-pricing-options">
              <legend>How is {statedPrice} listed in the flyer?</legend>
              {!storedQuantityProblem(item) ? (
                <label>
                  <input
                    type="radio"
                    name={`flyer-pricing-${item.item_id}`}
                    checked={pricingMode === "stored"}
                    onChange={() => {
                      setAssumed(false);
                      edited();
                      setPricingMode("stored");
                      setQuantity("");
                    }}
                  />
                  <span>
                    <strong>Use the flyer’s size or rate</strong>
                    <small>
                      {item.calc_basis ?? "Keep the existing flyer calculation"}
                    </small>
                  </span>
                </label>
              ) : null}
              <label>
                <input
                  type="radio"
                  name={`flyer-pricing-${item.item_id}`}
                  checked={pricingMode === "rate"}
                  onClick={() => {
                    if (pricingMode === "rate" && quantity === "") {
                      edited();
                      setQuantity("1");
                    }
                  }}
                  onChange={() => {
                    setAssumed(false);
                    edited();
                    setPricingMode("rate");
                    setQuantity("1");
                  }}
                />
                <span>
                  <strong>Per lb, kg, or another unit</strong>
                  <small>For example, {statedPrice}/lb</small>
                </span>
              </label>
              <label>
                <input
                  type="radio"
                  name={`flyer-pricing-${item.item_id}`}
                  checked={pricingMode === "package"}
                  onChange={() => {
                    setAssumed(false);
                    edited();
                    setPricingMode("package");
                    setQuantity("");
                  }}
                />
                <span>
                  <strong>For the whole package</strong>
                  <small>For example, {statedPrice} for a 500 g bag</small>
                </span>
              </label>
            </fieldset>
            <div className="quantity-inputs">
              {pricingMode === "package" ? (
                <label>
                  Package weight or count
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="Enter amount"
                    value={quantity}
                    onChange={(e) => {
                      setAssumed(false);
                      edited();
                      setQuantity(e.target.value);
                    }}
                  />
                </label>
              ) : null}
              {pricingMode !== "stored" ? (
                <label>
                  {pricingMode === "rate" ? "Priced per" : "Package unit"}
                  <select
                    className="select"
                    aria-label={
                      pricingMode === "rate" ? "Priced per" : "Package unit"
                    }
                    value={quantityUnit}
                    onChange={(e) => {
                      setAssumed(false);
                      edited();
                      setQuantityUnit(e.target.value);
                      if (pricingMode === "rate") setQuantity("1");
                    }}
                  >
                    {Object.keys(QUANTITY_UNITS).map((u) => (
                      <option key={u} value={u}>
                        {UNIT_LABELS[u as keyof typeof QUANTITY_UNITS]}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>
            <p className="fineprint">
              {pricingMode === "stored"
                ? "Using the quantity recorded in the flyer data. Choose another option to correct it."
                : pricingMode === "rate"
                  ? "Choose the unit printed next to the price. No package weight is needed."
                  : "Enter the total weight or number of items included in the price."}
            </p>
            {editorPrice != null && basis ? (
              <p className="flyer-pricing-preview" role="status">
                <span className="mb-1 block text-xs font-medium text-muted">
                  Comparison preview
                </span>
                {pricingMode === "stored"
                  ? "Flyer size or rate"
                  : pricingMode === "rate"
                    ? `${statedPrice} per ${quantityUnit}`
                    : `${statedPrice} for ${quantity} ${quantityUnit}`}
                {" → "}
                <strong>{displayedPrice(editorPrice, basis)}</strong>{" "}
                (calculated)
              </p>
            ) : null}
            <p className="fineprint">
              Changes save automatically to your profile for this item’s
              comparison.
            </p>
          </section>
        </ItemEditorPanel>
        <ItemEditorPanel tab="reference">
          <section
            className="item-editor__section item-editor__section--wide"
            aria-label="Edit market reference"
          >
            <h3>
              Market reference <span>Personal</span>
            </h3>
            <ReferenceSelection
              product={selected ?? null}
              observation={observation}
              loading={loading}
              kind={kind}
              custom={customMode}
              customReference={customReference}
            />
            <div
              className="reference-source"
              role="group"
              aria-label="Reference source"
            >
              <button
                ref={changeRef}
                type="button"
                className="reference-action"
                aria-pressed={pickerSource === "statscan"}
                onClick={() => {
                  setPickerSource("statscan");
                  setSearchOpen(true);
                  requestAnimationFrame(() => searchRef.current?.focus());
                }}
              >
                Statistics Canada
              </button>
              <button
                type="button"
                className="reference-action"
                aria-pressed={pickerSource === "custom"}
                onClick={() => {
                  setPickerSource("custom");
                  setCustomOpen(true);
                  setCustomActive(0);
                  requestAnimationFrame(() => customSearchRef.current?.focus());
                }}
              >
                Custom
              </button>
            </div>
            {pickerSource === "custom" ? (
              <div className="custom-reference-picker">
                <div className="reference-picker-heading">
                  <p>Your estimates · CAD</p>
                  <Link
                    className="reference-action"
                    href={`/references?${new URLSearchParams({ from: `${pathname}${params.size ? `?${params}` : ""}#edit-reference` })}`}
                  >
                    Manage custom references
                  </Link>
                </div>
                <div className="series-search">
                  <label htmlFor="custom-reference-search">
                    Search custom references
                  </label>
                  <input
                    id="custom-reference-search"
                    ref={customSearchRef}
                    type="search"
                    role="combobox"
                    aria-autocomplete="list"
                    aria-expanded={customOpen}
                    aria-controls="custom-reference-results"
                    aria-activedescendant={
                      customOpen && customResults[customActive]
                        ? `custom-option-${customResults[customActive].id}`
                        : undefined
                    }
                    placeholder="Search your saved estimates…"
                    value={customQuery}
                    onFocus={() => setCustomOpen(true)}
                    onBlur={() => setCustomOpen(false)}
                    onChange={(e) => {
                      setCustomQuery(e.target.value);
                      setCustomActive(0);
                      setCustomOpen(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.preventDefault();
                        e.stopPropagation();
                        setCustomOpen(false);
                        return;
                      }
                      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                        e.preventDefault();
                        setCustomOpen(true);
                        setCustomActive((v) =>
                          !customOpen
                            ? e.key === "ArrowDown"
                              ? 0
                              : Math.max(0, customResults.length - 1)
                            : Math.max(
                                0,
                                Math.min(
                                  customResults.length - 1,
                                  v + (e.key === "ArrowDown" ? 1 : -1),
                                ),
                              ),
                        );
                      }
                      if (
                        e.key === "Enter" &&
                        customOpen &&
                        customResults[customActive]
                      ) {
                        e.preventDefault();
                        choose(customResults[customActive].id);
                        setCustomOpen(false);
                        setCustomQuery("");
                      }
                    }}
                  />
                  {customOpen ? (
                    <ul
                      id="custom-reference-results"
                      role="listbox"
                      aria-label="Custom reference products"
                    >
                      {customResults.map((r, index) => (
                        <li
                          key={r.id}
                          id={`custom-option-${r.id}`}
                          role="option"
                          aria-selected={index === customActive}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            choose(r.id);
                            setCustomOpen(false);
                            setCustomQuery("");
                          }}
                        >
                          <strong>{r.name}</strong>
                          <span>
                            ${r.price} / {r.quantity} {r.unit} · Custom
                            {product === r.id ? " · Selected" : ""}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                {!customReferences.length ? (
                  <p>
                    No custom references yet.{" "}
                    <Link
                      href={`/references?${new URLSearchParams({ from: `${pathname}${params.size ? `?${params}` : ""}#edit-reference` })}`}
                    >
                      Create a custom reference
                    </Link>{" "}
                    to use your own average price.
                  </p>
                ) : !customReferences.some((r) =>
                    r.name
                      .toLowerCase()
                      .includes(customQuery.trim().toLowerCase()),
                  ) ? (
                  <p>No custom references match this search.</p>
                ) : null}
              </div>
            ) : (
              <>
                <ProvinceSelect
                  value={area || lookup?.scope || ""}
                  onChange={changeArea}
                />
                <div className="series-search">
                  <label htmlFor="reference-search">
                    Search reference products
                  </label>
                  <input
                    ref={searchRef}
                    id="reference-search"
                    type="search"
                    role="combobox"
                    aria-autocomplete="list"
                    aria-expanded="true"
                    aria-controls="reference-results"
                    aria-activedescendant={
                      results[active]
                        ? `series-${results[active].product_id}`
                        : undefined
                    }
                    placeholder="Try chicken, milk, apples…"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setActive(0);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.preventDefault();
                        setSearchOpen(false);
                        changeRef.current?.focus();
                        return;
                      }
                      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                        e.preventDefault();
                        setActive((v) =>
                          Math.max(
                            0,
                            Math.min(
                              results.length - 1,
                              v + (e.key === "ArrowDown" ? 1 : -1),
                            ),
                          ),
                        );
                      }
                      if (e.key === "Enter" && results[active]) {
                        e.preventDefault();
                        choose(results[active].product_id);
                      }
                    }}
                  />
                  <ul
                    id="reference-results"
                    role="listbox"
                    aria-label="Reference products"
                  >
                    {results.map((p, index) => (
                      <li
                        role="option"
                        aria-selected={index === active}
                        id={`series-${p.product_id}`}
                        key={p.product_id}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => choose(p.product_id)}
                      >
                        <strong>{p.display_name}</strong>
                        <span>{p.original_label}</span>
                      </li>
                    ))}
                  </ul>
                  {!results.length ? (
                    <p role="status">
                      No reference products match that search. Try a broader
                      product name.
                    </p>
                  ) : (
                    <p className="fineprint">
                      {terms.length
                        ? "Closest results"
                        : "Start typing to narrow the list"}{" "}
                      · use ↑ ↓ and Enter to select.
                    </p>
                  )}
                </div>
              </>
            )}
            <label>
              Product relationship
              <select
                className="select"
                value={kind}
                onChange={(e) => {
                  edited(false);
                  setKind(e.target.value as "exact" | "approximate");
                }}
              >
                <option value="exact">Exact product</option>
                <option value="approximate">Approximate category</option>
              </select>
            </label>
            <p>
              Reference choices stay in your profile. Browse filters and sorting
              use shared automatic and curated comparisons.
            </p>
            <button
              className="link-btn"
              type="button"
              onClick={() => {
                if (!saveChoice(key, null)) {
                  setMessage(
                    "Changes could not be saved because your database profile is unavailable.",
                  );
                  return;
                }
                pendingSave.current = false;
                priceEdited.current = false;
                setProduct(defaultProduct);
                setAutomaticSelection(true);
                setPickerSource(automaticCustom ? "custom" : "statscan");
                setQuantity("");
                setAssumed(false);
                setQuantityUnit(initialPriceUnit(item));
                setPricingMode(automaticCustom ? "stored" : defaultMode());
                setMessage("Using the suggested reference.");
              }}
            >
              Reset to suggested reference
            </button>
          </section>
        </ItemEditorPanel>
        <ItemEditorPanel tab="category">
          <section className="item-editor__section" aria-label="Edit category">
            <h3>
              Category <span>Shared</span>
            </h3>
            <p className="fineprint">
              Correct the category for this flyer listing.
            </p>
            <CategoryEditor item={item} />
          </section>
        </ItemEditorPanel>
        <div className="item-editor__feedback" aria-live="polite">
          {message &&
          message !== "Reference updated." &&
          message !== "Saving changes…" ? (
            <SaveFeedback
              saving={saveStatus.pending && !saveStatus.error}
              message={message}
            />
          ) : null}
        </div>
      </ItemEditor>
      {customMode && !customReference ? (
        <p className="notice">
          This custom reference was deleted. Choose another reference or reset
          to the suggestion.
        </p>
      ) : null}
      <ReferenceSelection
        product={selected ?? null}
        observation={observation}
        loading={loading}
        kind={kind}
        custom={customMode}
        customReference={customReference}
      />
      {item.price_basis === "manual" && (
        <p className="fineprint">Uses the manually corrected flyer price.</p>
      )}
      {selected || loading ? (
        <div className="reference-series">
          <div>
            {selected ? (
              <p>
                {kind === "approximate"
                  ? "Approximate product comparison"
                  : "Product comparison"}{" "}
                ·{" "}
                {product === item.benchmark?.product_id
                  ? `${item.benchmark?.confidence ?? "low"} confidence`
                  : automaticSelection && automaticCustom?.id === product
                    ? "Automatic Custom reference · not independently verified"
                    : "Personal reference · not independently verified"}
                {observation
                  ? customMode
                    ? ` · Custom · Your estimate${customReference?.date ? ` · ${customReference.date}` : ""}`
                    : ` · ${observation.geography} · ${referenceMonth(observation.ref_month)}`
                  : ""}
              </p>
            ) : (
              <p>Loading monthly average…</p>
            )}
          </div>
        </div>
      ) : null}
      {loading ? (
        <div className="reference-loading" role="status">
          Updating reference prices…
        </div>
      ) : basis && selected ? (
        <>
          {pct != null && difference != null ? (
            <p
              className={`reference-difference${pct > 3 ? " is-above" : Math.abs(pct) <= 3 ? " is-near" : ""}`}
            >
              <small>
                {isAssumed
                  ? "Estimated price difference"
                  : customMode
                    ? "Compared with your custom estimate"
                    : "Compared with the monthly average"}
              </small>
              <strong>
                {Math.abs(pct).toFixed(1)}%{" "}
                {pct < 0 ? "below" : pct > 0 ? "above" : "equal to"} average
              </strong>
              <span>
                {displayedPrice(Math.abs(difference), basis)}{" "}
                {pct < 0 ? "less" : pct > 0 ? "more" : "difference"}{" "}
                (calculated)
              </span>
            </p>
          ) : (
            <p className="notice">
              {pricing?.reason ??
                lookup?.reason ??
                "A comparable flyer unit price is unavailable."}{" "}
              {customMode
                ? "Enter the package size or pricing unit to compare."
                : "You can still explore the reference trend."}
            </p>
          )}
          {selected.canonical_unit === "per_100g" ? (
            <div className="mass-display-controls">
              <span>Compare weight prices in</span>
              <div
                className="seg"
                role="group"
                aria-label="Weight price display unit"
              >
                {(
                  [
                    ...(nativeBasis?.label !== "per kg" ? ["series"] : []),
                    "kg",
                    "lb",
                  ] as ("series" | "kg" | "lb")[]
                ).map((unit) => (
                  <button
                    type="button"
                    key={unit}
                    aria-pressed={
                      unit === massUnit ||
                      (massUnit === "series" &&
                        unit === "kg" &&
                        nativeBasis?.label === "per kg")
                    }
                    onClick={() => setMassUnit(unit)}
                  >
                    {unit === "series"
                      ? `Series unit (${nativeBasis?.label})`
                      : `per ${unit}`}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          <div className="price-context-cards">
            <div className="price-context-card price-context-card--flyer">
              <span>{item.merchant} · flyer</span>
              <strong>
                {canonical == null
                  ? item.price == null
                    ? "Not stated"
                    : money(item.price)
                  : displayedPrice(canonical, basis)}
              </strong>
              <small>
                {canonical == null
                  ? (pricing?.reason ??
                    "Set the weight or pricing unit in Edit item to compare.")
                  : isAssumed
                    ? `Assuming ${statedPrice} per ${effectiveUnit} (calculated)`
                    : enteredBasis
                      ? `${enteredBasis} → normalized price (calculated)`
                      : "Normalized from the flyer price (calculated)"}
              </small>
            </div>
            <div className="price-context-card">
              <span>
                {customMode
                  ? "Custom · Your estimate"
                  : "Statistics Canada average"}
              </span>
              <strong>
                {isAssumed ? "Estimate · " : ""}
                {displayedPrice(observation?.canonical_price ?? null, basis)}
              </strong>
              <small>
                {observation
                  ? customMode
                    ? `${customReference?.area || "Area not specified"}${customReference?.date ? ` · ${customReference.date}` : ""}`
                    : `${observation.geography} · ${referenceMonth(observation.ref_month)}`
                  : "No published average for this period"}
              </small>
            </div>
          </div>
          {!customMode &&
          observation &&
          observation.province_code !== lookup?.scope ? (
            <p className="fineprint">
              A provincial observation is unavailable for this month. Showing
              the Canada average and its history.
            </p>
          ) : null}
          {lookup?.stale ? (
            <p className="notice">
              This reference is older than the configured freshness threshold.
              Check the month before comparing.
            </p>
          ) : null}
          {lookup?.conditional ? (
            <p className="fineprint">
              The flyer has purchase conditions. Check the retailer’s terms.
            </p>
          ) : null}
          {isAssumed ? (
            <p className="notice">
              The pricing unit is assumed. Check the flyer and edit its price
              details before relying on this estimate.
            </p>
          ) : null}
          {customMode ? (
            <p className="fineprint">
              Custom reference entered by you. This approximate value is not
              independently verified or a published monthly average.
            </p>
          ) : (
            <>
              <p className="fineprint">
                StatCan averages include sales and promotions. This historical
                comparison is not guaranteed savings.
              </p>
              <ReferenceTrend
                history={lookup?.history ?? []}
                basis={basis}
                flyerPrice={canonical}
              />
            </>
          )}
        </>
      ) : !error || !product || customMode ? (
        <div className="trend-empty">
          <h3>No comparable reference selected</h3>
          <p>
            {customMode
              ? "Choose another custom reference or a Statistics Canada product to compare prices."
              : "Choose a matching product to compare prices and see its monthly history."}
          </p>
        </div>
      ) : null}

      {!customMode ? (
        <>
          <details className="quiet-details">
            <summary className="disclosure-trigger">
              <DisclosureTitle>
                About this reference & calculation
              </DisclosureTitle>
            </summary>
            {selected ? <p>Source series: {selected.original_label}.</p> : null}
            {canonical != null && selected?.canonical_unit === "per_100g" ? (
              <p className="weight-conversion">
                1 lb = 0.45359237 kg. For this flyer: $
                {(canonical * 10).toFixed(4)}
                /kg ≈ $
                {(convertMassPrice(canonical * 10, "kg", "lb") ?? 0).toFixed(4)}
                /lb (before rounding to cents).
              </p>
            ) : null}
            <p>
              Statistics Canada is a historical market reference, not an offer
              or a competing retailer. Its averages include sales and
              promotions. Product mix changes over time, so the trend is not a
              pure measure of inflation.
            </p>
            <p>
              Conversion:{" "}
              {effectiveQuantity
                ? `${effectiveQuantity} ${effectiveUnit} for the stated flyer price`
                : (item.calc_basis ?? "No reliable quantity is stored")}
              {basis ? ` → ${displayedPrice(canonical, basis)}` : ""}.
            </p>
            <p>
              {item.benchmark?.explanation ??
                "Reference selected for price context."}{" "}
              Quality flags:{" "}
              {[observation?.status, observation?.symbol]
                .filter(Boolean)
                .join(", ") || "none"}
              .
            </p>
          </details>
        </>
      ) : null}
      {error && pickerSource === "statscan" && (product || searchOpen) ? (
        <p role="alert">
          {error}{" "}
          <button className="link-btn" onClick={reload}>
            Try again
          </button>
        </p>
      ) : null}

      {!customMode ? (
        <>
          <p className="reference-attribution">
            Adapted from{" "}
            <a href="https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810024501">
              Statistics Canada, Monthly average retail prices for selected
              products
            </a>
            {observation ? `, ${referenceMonth(observation.ref_month)}` : ""}.
            This does not constitute an endorsement by Statistics Canada of this
            product.{" "}
            <a href="https://www.statcan.gc.ca/en/terms-conditions/open-licence">
              Open Licence
            </a>
            .
          </p>
          <Link
            className="link-btn"
            href={
              selected
                ? `/trends?${new URLSearchParams({ product: selected.product_id, ...(observation ? { geography: observation.geography_id } : {}) })}`
                : "/trends"
            }
          >
            Explore Statistics Canada price trends →
          </Link>
        </>
      ) : null}
    </section>
  );
}
