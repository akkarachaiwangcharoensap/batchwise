export const FLYER_POSTAL_KEY = "flyer:download-postal:v1";

export const FLYER_SELECTION_PREFIX = "flyer:download-selection:v1:";
export const POSTAL_PATTERN =
  /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]\d[ABCEGHJ-NPRSTV-Z]\d$/;

export interface AvailableFlyer {
  id: string;
  store: string;
  merchant: string;
  name: string;
  logoUrl?: string | null;
  validFrom: string | null;
  validTo: string | null;
}
export interface FlyerCatalog {
  locations: string[];
  flyers: AvailableFlyer[];
}
export interface FlyerSelection {
  stores: string[];
  flyers: { id: string; selected: boolean }[];
}

export function validFlyerIds(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= 2000 &&
    value.every(
      (id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id),
    )
  );
}

export function selectionKey(locations: string[]): string {
  return FLYER_SELECTION_PREFIX + [...new Set(locations)].sort().join(",");
}

export function parseFlyerSelection(value: string): FlyerSelection {
  const parsed = JSON.parse(value);
  if (
    !parsed ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    Object.keys(parsed).some((key) => !["stores", "flyers"].includes(key)) ||
    !Array.isArray(parsed.stores) ||
    parsed.stores.length > 2000 ||
    !parsed.stores.every(
      (store: unknown) =>
        typeof store === "string" && store.length > 0 && store.length <= 200,
    ) ||
    !Array.isArray(parsed.flyers) ||
    parsed.flyers.length > 2000 ||
    !parsed.flyers.every(
      (flyer: { id?: unknown; selected?: unknown } | null) =>
        flyer &&
        validFlyerIds([flyer.id]) &&
        typeof flyer.selected === "boolean",
    )
  )
    throw new Error("Invalid saved flyer selection.");
  return parsed as FlyerSelection;
}

export function selectedFlyers(
  catalog: FlyerCatalog,
  saved: FlyerSelection,
): string[] {
  const choices = new Map(
    saved.flyers.map((flyer) => [flyer.id, flyer.selected]),
  );
  return catalog.flyers
    .filter(
      (flyer) => choices.get(flyer.id) ?? saved.stores.includes(flyer.store),
    )
    .map((flyer) => flyer.id);
}

export function rememberFlyers(
  catalog: FlyerCatalog,
  saved: FlyerSelection,
  selected: string[],
): FlyerSelection {
  const currentStores = new Set(catalog.flyers.map((flyer) => flyer.store));
  const currentIds = new Set(catalog.flyers.map((flyer) => flyer.id));
  const ids = new Set(selected);
  return {
    stores: [
      ...new Set([
        ...saved.stores.filter((store) => !currentStores.has(store)),
        ...catalog.flyers
          .filter((flyer) => ids.has(flyer.id))
          .map((flyer) => flyer.store),
      ]),
    ]
      .slice(-2000)
      .sort(),
    flyers: [
      ...saved.flyers.filter((flyer) => !currentIds.has(flyer.id)),
      ...catalog.flyers.map((flyer) => ({
        id: flyer.id,
        selected: ids.has(flyer.id),
      })),
    ].slice(-2000),
  };
}
