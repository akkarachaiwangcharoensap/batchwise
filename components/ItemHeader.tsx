import type { ItemDetail } from "@/lib/types";
import {
  itemName,
  money,
  savings,
  thumbSrc,
  unitPriceText,
} from "@/lib/format";
import DisclosureTitle from "./DisclosureTitle";
import ExtractionBadge from "./ExtractionBadge";
import { ItemEditLink } from "./ItemEditor";
import { ItemClarifyLink } from "./ItemPageTabs";
import LocalDate from "./LocalDate";
import PlannerActions from "./PlannerActions";
import PriceTag from "./PriceTag";
import Tags from "./Tags";
import Thumb from "./Thumb";
import Icon from "./ui/Icon";

export default function ItemHeader({ item }: { item: ItemDetail }) {
  const src = thumbSrc(item);
  const unit = unitPriceText(item);
  const save = savings(item);
  return (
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
        {item.brand ? <p className="detail__brand">{item.brand}</p> : null}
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
            {item.valid_from && Date.parse(item.valid_from) > Date.now() ? (
              <>
                This flyer starts on <LocalDate iso={item.valid_from} />. This
                price is not active yet.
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
            {item.product_correction.manual_fields.includes("quantity")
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
            <Icon name="edit" />
            Edit item
          </ItemEditLink>
          {item.provenance?.automatic && <ItemClarifyLink />}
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
  );
}
