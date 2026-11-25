#!/usr/bin/env python3
"""
flyer_ingest.py - weekly job: fetch Flipp flyers + items and store them in SQLite for a web app.

Standalone: needs only Python 3.9+ and `requests`. SQLite is used in WAL mode, so the web
app can read the database while this job writes.

CRON (flyers usually turn over Thursday; the job is idempotent, so running daily is also fine)
    0 6 * * 4  /usr/bin/python3 /opt/flyers/flyer_ingest.py \
                 --db /var/lib/flyers/flyers.db --location K1N6E2:ottawa-on \
                 --log-file /var/log/flyer_ingest.log
Exit codes: 0 ok | 1 partial (some flyers failed) | 2 failed/nothing fetched | 3 another run in progress

USAGE
    python flyer_ingest.py --location K1N6E2:ottawa-on [--location K2P1A1:ottawa-on ...]
    python flyer_ingest.py --location K1N6E2:ottawa-on --dry-run   # fetch + classify into memory, print summary
    python flyer_ingest.py --db flyers.db --reclassify              # re-derive categories from stored raw data (no network)
    python flyer_ingest.py --selftest                               # check the classification rules offline
    Env fallbacks: FLYER_DB, FLYER_LOCATIONS="K1N6E2:ottawa-on,K2P1A1:ottawa-on"
    The part after ':' is the Flipp site region slug (copy it from a flipp.com URL); it is used to build links.

DATA MODEL - truth first, inference clearly labelled
  Verbatim from the flyer (never altered, only whitespace-collapsed):
      name, brand, description, price, original_price, pre_price_text, post_price_text, sale_story,
      valid_from/valid_to, image URLs, source_category (whatever category the API itself supplied),
      and the full untouched API payload in raw_json.
  Derived by this script (each says how it was derived, so the app never presents a guess as fact):
      category + category_basis (name|description|source_category|none) + category_rule (matched word)
        + category_confidence (high|medium|low) + category_note.  Unclear items are 'uncategorized'.
      storage (fresh|frozen|shelf_stable|unknown) + storage_basis (explicit|inferred|assumed|none)
      calc_unit_price / calc_unit / calc_basis  (normalised $/100g, $/100mL or $/each)
      price_display (the price as composed from the flyer's own price pieces)
  Links: link_source says whether the URL came from the API ('api') or was constructed ('constructed').

TABLES  fetch_runs, locations, merchants, flyers, flyer_locations, items
VIEWS   v_current_items, v_current_items_by_location   (only flyers valid right now)
    SELECT merchant, name, price_display, category, storage, item_url
      FROM v_current_items WHERE category='meat' AND storage='fresh' ORDER BY calc_unit_price;
"""
from __future__ import annotations

import argparse
import contextlib
import hashlib
import json
import logging
import os
import random
import re
import sqlite3
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlencode

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

try:                                    # POSIX only; used to stop overlapping cron runs
    import fcntl
except ImportError:                     # pragma: no cover
    fcntl = None

log = logging.getLogger("flyer_ingest")

SCHEMA_VERSION = 1
API_BASE = "https://flyers-ng.flippback.com/api/flipp"
FLYERS_URL = API_BASE + "/data"
FLYER_ITEMS_URL = API_BASE + "/flyers/{flyer_id}/flyer_items"
WEB_BASE = "https://flipp.com/en-ca"
LINK_KEYS = ("url", "web_url", "share_url", "item_url", "flyer_url", "permalink", "path")
POSTAL_RE = re.compile(r"^[A-Za-z]\d[A-Za-z]\d[A-Za-z]\d$")

# --------------------------------------------------------------------------- #
# Schema
# --------------------------------------------------------------------------- #
SCHEMA = """
CREATE TABLE IF NOT EXISTS fetch_runs (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at      TEXT NOT NULL,
    finished_at     TEXT,
    status          TEXT NOT NULL DEFAULT 'running',      -- running | ok | partial | failed
    flyers_listed   INTEGER NOT NULL DEFAULT 0,
    flyers_fetched  INTEGER NOT NULL DEFAULT 0,
    items_written   INTEGER NOT NULL DEFAULT 0,
    items_removed   INTEGER NOT NULL DEFAULT 0,
    error_count     INTEGER NOT NULL DEFAULT 0,
    notes           TEXT
);
CREATE TABLE IF NOT EXISTS locations (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    postal_code     TEXT NOT NULL UNIQUE,
    region_slug     TEXT,
    last_fetched_at TEXT
);
CREATE TABLE IF NOT EXISTS merchants (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    name               TEXT NOT NULL UNIQUE,
    source_merchant_id TEXT,
    logo_url           TEXT
);
CREATE TABLE IF NOT EXISTS flyers (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    source_flyer_id    TEXT NOT NULL UNIQUE,
    merchant_id        INTEGER NOT NULL REFERENCES merchants(id),
    name               TEXT,
    categories_json    TEXT,                              -- flyer-level categories exactly as supplied
    valid_from         TEXT,                              -- UTC 'YYYY-MM-DD HH:MM:SS'
    valid_to           TEXT,
    flyer_url          TEXT,
    link_source        TEXT,                              -- api | constructed
    item_count         INTEGER NOT NULL DEFAULT 0,
    items_fetched_at   TEXT,
    first_seen_at      TEXT NOT NULL,
    last_seen_at       TEXT NOT NULL,
    first_seen_run_id  INTEGER,
    last_seen_run_id   INTEGER,
    raw_json           TEXT
);
CREATE TABLE IF NOT EXISTS flyer_locations (
    flyer_id     INTEGER NOT NULL REFERENCES flyers(id)    ON DELETE CASCADE,
    location_id  INTEGER NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    last_seen_at TEXT NOT NULL,
    PRIMARY KEY (flyer_id, location_id)
);
CREATE TABLE IF NOT EXISTS items (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    flyer_id            INTEGER NOT NULL REFERENCES flyers(id) ON DELETE CASCADE,
    source_item_id      TEXT NOT NULL,
    -- verbatim from the flyer
    name                TEXT,
    brand               TEXT,
    description         TEXT,
    price               REAL,
    original_price      REAL,
    pre_price_text      TEXT,
    post_price_text     TEXT,
    sale_story          TEXT,
    valid_from          TEXT,
    valid_to            TEXT,
    image_url           TEXT,
    cutout_image_url    TEXT,
    item_url            TEXT,
    link_source         TEXT,
    source_category     TEXT,
    -- derived (see module docstring)
    price_display       TEXT,
    category            TEXT NOT NULL DEFAULT 'uncategorized',
    category_basis      TEXT,
    category_rule       TEXT,
    category_confidence TEXT,
    category_note       TEXT,
    storage             TEXT NOT NULL DEFAULT 'unknown',
    storage_basis       TEXT,
    calc_unit_price     REAL,
    calc_unit           TEXT,                              -- per_100g | per_100ml | per_each
    calc_basis          TEXT,
    -- bookkeeping
    content_hash        TEXT,
    raw_json            TEXT,
    first_seen_at       TEXT NOT NULL,
    last_seen_at        TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    first_seen_run_id   INTEGER,
    last_seen_run_id    INTEGER,
    UNIQUE (flyer_id, source_item_id)
);
CREATE INDEX IF NOT EXISTS idx_items_flyer     ON items(flyer_id);
CREATE INDEX IF NOT EXISTS idx_items_category  ON items(category, storage);
CREATE INDEX IF NOT EXISTS idx_items_name      ON items(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_flyers_valid    ON flyers(valid_to, valid_from);
CREATE INDEX IF NOT EXISTS idx_flyers_merchant ON flyers(merchant_id);

DROP VIEW IF EXISTS v_current_items;
CREATE VIEW v_current_items AS
SELECT i.id AS item_id, m.name AS merchant, f.id AS flyer_id, f.source_flyer_id, f.name AS flyer_name,
       f.flyer_url, i.name, i.brand, i.description, i.price, i.original_price, i.price_display,
       i.pre_price_text, i.post_price_text, i.sale_story, i.source_category,
       i.category, i.category_confidence, i.category_basis, i.storage, i.storage_basis,
       i.calc_unit_price, i.calc_unit, i.calc_basis, i.image_url, i.cutout_image_url,
       i.item_url, i.link_source,
       COALESCE(i.valid_from, f.valid_from) AS valid_from, COALESCE(i.valid_to, f.valid_to) AS valid_to
FROM items i
JOIN flyers f    ON f.id = i.flyer_id
JOIN merchants m ON m.id = f.merchant_id
WHERE (COALESCE(i.valid_from, f.valid_from) IS NULL OR COALESCE(i.valid_from, f.valid_from) <= datetime('now'))
  AND (COALESCE(i.valid_to,   f.valid_to)   IS NULL OR COALESCE(i.valid_to,   f.valid_to)   >= datetime('now'));

DROP VIEW IF EXISTS v_current_items_by_location;
CREATE VIEW v_current_items_by_location AS
SELECT l.postal_code, v.*
FROM v_current_items v
JOIN flyer_locations fl ON fl.flyer_id = v.flyer_id
JOIN locations l        ON l.id = fl.location_id;
"""

ITEM_COLS = [
    "flyer_id", "source_item_id", "name", "brand", "description", "price", "original_price", "pre_price_text",
    "post_price_text", "sale_story", "valid_from", "valid_to", "image_url", "cutout_image_url", "item_url",
    "link_source", "source_category", "price_display", "category", "category_basis", "category_rule",
    "category_confidence", "category_note", "storage", "storage_basis", "calc_unit_price", "calc_unit",
    "calc_basis", "content_hash", "raw_json", "first_seen_at", "last_seen_at", "updated_at",
    "first_seen_run_id", "last_seen_run_id",
]
_NO_UPDATE = {"flyer_id", "source_item_id", "first_seen_at", "first_seen_run_id", "updated_at"}
UPSERT_ITEM = (
    f"INSERT INTO items ({', '.join(ITEM_COLS)}) VALUES ({', '.join(':' + c for c in ITEM_COLS)}) "
    "ON CONFLICT(flyer_id, source_item_id) DO UPDATE SET "
    + ", ".join(f"{c}=excluded.{c}" for c in ITEM_COLS if c not in _NO_UPDATE)
    + ", updated_at = CASE WHEN items.content_hash IS excluded.content_hash "
      "THEN items.updated_at ELSE excluded.updated_at END"
)


# --------------------------------------------------------------------------- #
# Small helpers
# --------------------------------------------------------------------------- #
def now_str(offset: timedelta | None = None) -> str:
    return ((datetime.now(timezone.utc)) + (offset or timedelta())).strftime("%Y-%m-%d %H:%M:%S")


def first(d: dict, *keys: str, default: Any = None) -> Any:
    for k in keys:
        v = d.get(k)
        if v is not None and v != "" and v != [] and v != {}:
            return v
    return default


def clean(v: Any) -> str | None:
    """Whitespace-collapse only; the wording itself is untouched."""
    if v is None:
        return None
    text = " ".join(str(v).split())
    return text or None


def money(v: Any) -> float | None:
    if v is None or v == "":
        return None
    t = str(v).replace(",", "")
    m = re.search(r"\d+(?:\.\d+)?", t)
    if not m:
        return None
    x = float(m.group())
    return x / 100 if "¢" in t else x


def category_text(value: Any) -> str | None:
    if isinstance(value, dict):
        value = value.get("name") or value.get("title")
    if isinstance(value, list):
        return clean(", ".join(filter(None, (category_text(v) for v in value)))) or None
    return clean(value)


def to_utc(value: Any, end_of_day: bool = False) -> str | None:
    """Normalise an ISO timestamp/date to UTC 'YYYY-MM-DD HH:MM:SS' (None if absent/unparseable)."""
    if not value:
        return None
    text = str(value).strip()
    date_only = bool(re.fullmatch(r"\d{4}-\d{2}-\d{2}", text))
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    if date_only and end_of_day:
        dt += timedelta(days=1) - timedelta(seconds=1)
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def api_link(obj: dict) -> str | None:
    for k in LINK_KEYS:
        v = obj.get(k)
        if not isinstance(v, str) or re.search(r"\.(jpe?g|png|webp|gif)(\?|$)", v, re.I):
            continue
        if v.startswith("http") and "flipp.com" in v:
            return v
        if v.startswith("/") and len(v) > 1:
            return "https://flipp.com" + v
    return None


def site_url(kind: str, obj_id: Any, title: str, region: str, postal: str) -> str:
    slug = slugify(title or "")
    parts = [WEB_BASE] + ([region] if region else []) + [kind, f"{obj_id}-{slug}" if slug else str(obj_id)]
    return "/".join(parts) + "?" + urlencode({"postal_code": postal})


# --------------------------------------------------------------------------- #
# Classification: category
# --------------------------------------------------------------------------- #
def _rx(words: list[str]) -> re.Pattern:
    return re.compile(r"\b(?:" + "|".join(words) + r")(?:e?s)?\b", re.I)


# ORDER MATTERS: earlier categories win when a name matches several ("orange juice" -> beverages,
# not produce; "potato chips" -> snacks; "diced tomatoes" -> canned). A multi-category match is
# reported as confidence 'medium' with the other candidates listed in category_note.
CATEGORY_RULES: list[tuple[str, re.Pattern]] = [(c, _rx(w)) for c, w in [
    ("apparel", ["clothing", "apparel", "shirts?", "t-shirts?", "tees?", "jeans", "pants", "shorts", "leggings",
                 "socks?", "underwear", "boxers?", "bras?", "pajamas?", "pyjamas?", "sweaters?", "hoodies?",
                 "jackets?", "coats?", "shoes?", "boots?", "slippers?", "sandals?", "sneakers?", "gloves?",
                 "mittens?", "toques?", "scarf", "scarves", "hats?", "dress(?:es)?", "costumes?", "swimwear", "tights"]),
    ("general_merchandise", ["toys?", "lego", "batter(?:y|ies)", "tvs?", "televisions?", "laptops?", "headphones?",
                 "earbuds?", "phone cases?", "vacuums?", "cookware", "bakeware", "furniture", "bedding", "pillows?",
                 "blankets?", "curtains?", "candles?", "decor", "ornaments?", "gift cards?", "light bulbs?",
                 "air fryers?", "blenders?", "kettles?", "slow cookers?", "pressure cookers?", "cutlery", "dinnerware",
                 "storage bins?", "luggage", "backpacks?", "wrapping paper", "greeting cards?", "stationery",
                 "school supplies", "notebooks?", "bouquets?", "poinsettias?", "christmas (?:lights|trees?)"]),
    ("household", ["toilet paper", "bathroom tissue", "paper towels?", "facial tissues?", "napkins?", "laundry",
                 "detergent", "fabric softener", "dish soap", "dish ?washing", "dishwasher", "garbage bags?",
                 "trash bags?", "freezer bags?", "sandwich bags?", "food storage", "aluminum foil", "plastic wrap",
                 "parchment", "cleaner", "disinfectant", "bleach", "air fresheners?", "sponges?"]),
    ("baby", ["diapers?", "baby formula", "infant formula", "baby wipes", "baby food"]),
    ("pet", ["dog food", "cat food", "cat litter", "kitty litter", "dog treats?", "cat treats?", "pet food"]),
    ("personal_care", ["shampoo", "conditioner", "body wash", "deodorant", "toothpaste", "toothbrush(?:es)?",
                 "mouthwash", "razors?", "lotion", "sunscreen", "makeup", "cosmetics?", "lip balm", "hand soap",
                 "bar soap", "vitamins?", "supplements?", "pain relief", "bandages?", "tampons?"]),
    ("prepared_meals", ["pizza(?!\\s+(?:sauce|dough|seasoning|spice|crust))", "pizza pops?", "perogies", "pierogies",
                 "pot pies?", "lasagn[ae]", "entr[eé]es?", "dumplings?", "egg rolls?", "spring rolls?", "samosas?",
                 "nuggets?", "popcorn chicken", "chicken (?:strips|fingers|tenders|burgers)",
                 "fish (?:sticks|fingers|cakes|burgers)", "fries", "french fries", "hash browns?", "tater tots?",
                 "waffles?", "frozen (?:dinners?|meals?)", "ready meals?", "meal kits?", "sushi", "rotisserie",
                 "sandwich(?:es)?", "burritos?", "appetizers?", "quiche"]),
    ("beverages", ["juice", "pop", "soda", "soft drinks?", "sparkling water", "water", "coffee", "tea", "energy drinks?",
                 "sports drinks?", "kombucha", "lemonade", "coconut water", "(?:almond|soy|oat) (?:milk|beverage)",
                 "beer", "wine", "cider", "vodka", "whisky"]),
    ("snacks_sweets", ["chips", "crisps", "cookies?", "candy", "candies", "chocolate", "gummies", "popcorn",
                 "pretzels?", "granola bars?", "snack bars?", "cakes?", "cupcakes?", "donuts?", "doughnuts?",
                 "brownies", "pies?", "ice cream", "gelato", "popsicles?", "sorbet", "pudding", "marshmallows?"]),
    ("canned_jarred", ["canned", "tinned", "soups?", "broth", "(?:chicken|beef|vegetable) stock", "bouillon",
                 "baked beans", "kidney beans", "black beans", "white beans", "pinto beans", "navy beans",
                 "refried beans", "chickpeas?", "diced tomato", "crushed tomato", "stewed tomato",
                 "tomato (?:sauce|paste|puree)", "pasta sauce", "pizza sauce", "tuna(?! (?:steaks?|fillets?|loins?))",
                 "sardines?", "chili(?! peppers?| powder)", "stew", "olives?", "pickles?", "relish", "applesauce",
                 "pie filling", "evaporated milk", "condensed milk", "coconut milk", "jarred", "salsa"]),
    ("pantry", ["rice", "pasta", "spaghetti", "macaroni", "penne", "noodles?", "flour", "sugar", "oats?", "oatmeal",
                 "cereal", "granola", "peanut butter", "almond butter", "nut butter", "jam", "jelly", "honey",
                 "(?:maple )?syrup", "(?:olive|canola|vegetable|cooking|coconut|sesame) oil", "oil", "vinegar",
                 "salt", "spices?", "(?:black|white|ground|cracked) pepper", "peppercorns?", "seasoning",
                 "crackers?", "nuts?", "almonds?", "walnuts?", "pecans?", "cashews?", "peanuts?", "pistachios?",
                 "raisins?", "dried (?:fruit|cranberries|apricots?)", "lentils?", "dried beans?", "quinoa", "couscous",
                 "bread crumbs?", "cornstarch", "baking (?:soda|powder|chocolate)", "yeast", "ketchup", "mustard",
                 "mayo(?:nnaise)?", "(?:bbq|barbecue|soy|hot|worcestershire|teriyaki) sauce", "salad dressing",
                 "dressing", "marinade", "pancake mix", "cake mix", "stuffing", "gravy",
                 "(?:chia|flax|sunflower|pumpkin) seeds?"]),
    ("dairy_eggs", ["milk", "cheese", "cheddar", "mozzarella", "yogh?urt", "butter", "margarine", "eggs?", "cream",
                 "sour cream", "cottage cheese", "creamer", "kefir"]),
    ("bakery", ["bread", "buns?", "rolls?", "bagels?", "muffins?", "croissants?", "baguettes?", "tortillas?", "pitas?",
                 "naan", "loaf", "loaves", "scones?", "danish", "bakery"]),
    ("seafood", ["fish", "salmon", "shrimp", "prawns?", "cod", "tilapia", "haddock", "halibut", "trout",
                 "tuna (?:steaks?|fillets?|loins?)", "scallops?", "lobster", "crab", "mussels?", "clams?", "oysters?",
                 "seafood", "basa", "pollock", "calamari"]),
    ("meat", ["chicken", "beef", "pork", "turkey", "lamb", "veal", "steaks?", "roasts?", "ribs?", "brisket", "chops?",
                 "tenderloin", "sausages?", "bacon", "ham", "wings?", "drumsticks?", "thighs?", "breasts?",
                 "ground (?:beef|pork|chicken|turkey)", "patt(?:y|ies)", "burgers?", "meatballs?", "wieners?",
                 "hot dogs?", "pepperoni", "salami", "bologna", "deli meats?", "cold cuts?", "jerky", "ribeye",
                 "sirloin", "bison", "duck"]),
    ("produce", ["apples?", "bananas?", "oranges?", "clementines?", "mandarins?", "grapes?", "berr(?:y|ies)",
                 "strawberr(?:y|ies)", "blueberr(?:y|ies)", "raspberr(?:y|ies)", "blackberr(?:y|ies)",
                 "cranberr(?:y|ies)", "cherr(?:y|ies)", "lemons?", "limes?", "avocados?", "potato", "yams?", "onions?",
                 "garlic", "carrots?", "celery", "cabbage", "broccoli", "cauliflower", "peppers?", "tomato",
                 "cucumbers?", "lettuce", "spinach", "kale", "mushrooms?", "squash", "pumpkins?", "corn", "zucchini",
                 "beets?", "turnips?", "parsnips?", "pears?", "peach", "plums?", "melons?", "watermelon",
                 "pineapples?", "mangos?", "mangoes", "cantaloupe", "asparagus", "green beans?", "radish", "leeks?",
                 "ginger", "salad", "peas", "herbs?", "cilantro", "parsley", "basil", "kiwi", "pomegranate",
                 "grapefruits?", "nectarines?", "apricots?", "eggplant", "sprouts?", "bok choy", "produce",
                 "vegetables?", "fruits?"]),
]]

# Fallback when the NAME gives nothing: map the API's own category text (broad departments).
SOURCE_MAP: list[tuple[re.Pattern, str]] = [(re.compile(p, re.I), c) for p, c in [
    (r"produce|fruit|vegetable", "produce"), (r"\bmeat|poultry", "meat"), (r"seafood|\bfish", "seafood"),
    (r"dairy|\begg|cheese", "dairy_eggs"), (r"bakery|bread", "bakery"), (r"canned", "canned_jarred"),
    (r"pantry|dry goods|baking", "pantry"), (r"beverage|drink", "beverages"), (r"snack|candy|sweet|dessert", "snacks_sweets"),
    (r"household|cleaning|paper goods", "household"), (r"health|beauty|personal care|pharmacy", "personal_care"),
    (r"baby", "baby"), (r"\bpet", "pet"), (r"cloth|apparel|footwear", "apparel"),
    (r"electronic|toys|home|garden|seasonal|general merch", "general_merchandise"),
]]


def categorize(name: str, brand: str, description: str, source_category: str) -> dict:
    """Conservative: name first, description as a weak fallback, API category last; else 'uncategorized'."""
    from grocery_pipeline.common.identity import product_identity

    if identity := product_identity(name, brand):
        return {"category": identity["category"], "category_basis": "name",
                "category_rule": identity["rule"], "category_confidence": "high",
                "category_note": identity["reason"]}
    head = f"{name} {brand}"

    def hits(text: str) -> list[tuple[str, str]]:
        return [(c, m.group(0)) for c, rx in CATEGORY_RULES if text and (m := rx.search(text))]

    src_cat = next((c for rx, c in SOURCE_MAP if source_category and rx.search(source_category)), None)
    found = hits(head)
    basis, conf = "name", None
    if not found:
        found, basis = hits(description), "description"
    if found:
        cat, rule = found[0]
        distinct = list(dict.fromkeys(c for c, _ in found))
        conf = "high" if len(distinct) == 1 else "medium"
        if basis == "description":
            conf = "low"                      # descriptions mention other products ("great with chicken")
        notes = []
        if len(distinct) > 1:
            notes.append("also matched: " + ", ".join(distinct[1:]))
        if src_cat and src_cat != cat:
            notes.append(f"source category '{source_category}' suggests {src_cat}")
            conf = "low"
        return {"category": cat, "category_basis": basis, "category_rule": rule,
                "category_confidence": conf, "category_note": "; ".join(notes) or None}
    if src_cat:
        return {"category": src_cat, "category_basis": "source_category", "category_rule": source_category,
                "category_confidence": "medium", "category_note": None}
    return {"category": "uncategorized", "category_basis": "none", "category_rule": None,
            "category_confidence": None, "category_note": None}


# --------------------------------------------------------------------------- #
# Classification: fresh vs frozen vs shelf-stable
# --------------------------------------------------------------------------- #
_FROZEN_EXPLICIT = re.compile(r"\b(?:frozen|freezer(?!\s+bags?)|iqf|ice glazed)\b", re.I)
_FROZEN_INFERRED = re.compile(
    r"\b(?:breaded|battered|nuggets?|popcorn chicken|chicken (?:strips|fingers|tenders|burgers)|"
    r"fish (?:sticks|fingers|cakes|burgers)|entr[eé]es?|lasagn[ae]|egg rolls?|spring rolls?|samosas?|appetizers?|"
    r"perogies|pierogies|fries|french fries|hash browns?|pizza(?!\s+(?:sauce|dough|seasoning|spice|crust))|"
    r"pot pies?|waffles?|dumplings?|tater tots?|ice cream|gelato|popsicles?|sorbet)(?:e?s)?\b", re.I)
_FRESH_OVERRIDE = re.compile(r"never[- ]frozen|not (?:previously )?frozen|fresh\s*(?:or|/|&)\s*frozen", re.I)
_SHELF = {"pantry", "canned_jarred", "snacks_sweets"}
_FRESH_TYPES = {"meat", "dairy_eggs", "bakery", "produce"}


def detect_storage(name: str, brand: str, description: str, source_category: str, category: str) -> tuple[str, str]:
    head = f"{name} {brand} {source_category}"
    if _FRESH_OVERRIDE.search(f"{head} {description}"):
        return "fresh", "explicit"
    if _FROZEN_EXPLICIT.search(head):
        return "frozen", "explicit"
    if _FROZEN_INFERRED.search(head):
        return "frozen", "inferred"
    if re.search(r"\b(?:frozen|keep frozen|sold frozen)\b", description, re.I) and not re.search(r"\bfresh\b", head, re.I):
        return "frozen", "explicit"
    if re.search(r"\bfresh\b", head, re.I):
        return "fresh", "explicit"
    if category in _SHELF:
        return "shelf_stable", "inferred"
    if category in _FRESH_TYPES:
        return "fresh", "assumed"        # no frozen wording found - the app should treat this as unconfirmed
    return "unknown", "none"             # includes seafood without wording (often frozen) and non-food


# --------------------------------------------------------------------------- #
# Price display + normalised unit price
# --------------------------------------------------------------------------- #
from grocery_pipeline.common.units import calc_unit, price_display


def derive(rec: dict) -> dict:
    """All inferred columns for one item (pure function; reused by --reclassify)."""
    cat = categorize(rec.get("name") or "", rec.get("brand") or "", rec.get("description") or "",
                     rec.get("source_category") or "")
    storage, basis = detect_storage(rec.get("name") or "", rec.get("brand") or "", rec.get("description") or "",
                                    rec.get("source_category") or "", cat["category"])
    unit_price, unit, ubasis = calc_unit(rec)
    return {**cat, "storage": storage, "storage_basis": basis,
            "calc_unit_price": None if unit_price is None else round(unit_price, 4),
            "calc_unit": unit, "calc_basis": ubasis,
            "price_display": price_display(rec.get("price"), rec.get("pre_price_text"),
                                           rec.get("post_price_text"), rec.get("sale_story"))}


# --------------------------------------------------------------------------- #
# API
# --------------------------------------------------------------------------- #
def make_session() -> requests.Session:
    s = requests.Session()
    s.mount("https://", HTTPAdapter(max_retries=Retry(
        total=4, backoff_factor=1.5, status_forcelist=(429, 500, 502, 503, 504),
        allowed_methods=("GET",), respect_retry_after_header=True)))
    s.headers.update({"User-Agent": "flyer-ingest/1.0 (personal use)", "Accept": "application/json"})
    return s


def _sid() -> str:
    return "".join(random.choice("0123456789") for _ in range(16))


def fetch_flyers(session: requests.Session, postal: str) -> dict:
    r = session.get(FLYERS_URL, params={"locale": "en", "postal_code": postal, "sid": _sid()}, timeout=30)
    r.raise_for_status()
    data = r.json()
    if not isinstance(data, dict) or not isinstance(data.get("flyers"), list):
        raise ValueError("unexpected flyers response shape (API may have changed)")
    return data


def fetch_items(session: requests.Session, flyer_id: Any) -> list:
    r = session.get(FLYER_ITEMS_URL.format(flyer_id=flyer_id), params={"locale": "en", "sid": _sid()}, timeout=30)
    r.raise_for_status()
    data = r.json()
    if isinstance(data, dict):
        data = data.get("items") or data.get("flyer_items") or []
    if not isinstance(data, list):
        raise ValueError("unexpected items response shape (API may have changed)")
    return data


# --------------------------------------------------------------------------- #
# Record building
# --------------------------------------------------------------------------- #
def build_item(raw: dict, flyer: dict, region: str, postal: str) -> dict:
    name = clean(first(raw, "name", "title")) or ""
    description = clean(first(raw, "description"))
    price = money(first(raw, "current_price", "price"))
    sid = first(raw, "id", "flyer_item_id", "item_id")
    if sid is None:   # no id from the API: derive a stable key from the content
        sid = "h:" + hashlib.sha1(f"{name}|{price}|{description}".encode()).hexdigest()[:16]
    url = api_link(raw)
    rec = {
        "source_item_id": str(sid),
        "name": name, "brand": clean(first(raw, "brand")), "description": description,
        "price": price, "original_price": money(first(raw, "original_price")),
        "pre_price_text": clean(first(raw, "pre_price_text")), "post_price_text": clean(first(raw, "post_price_text")),
        "sale_story": clean(first(raw, "sale_story")),
        "valid_from": to_utc(first(raw, "valid_from")), "valid_to": to_utc(first(raw, "valid_to"), end_of_day=True),
        "image_url": first(raw, "image_url", "large_image_url"), "cutout_image_url": first(raw, "cutout_image_url"),
        "item_url": url or (site_url("item", sid, name, region, postal) if not str(sid).startswith("h:") else None),
        "link_source": "api" if url else ("constructed" if not str(sid).startswith("h:") else None),
        "source_category": category_text(first(raw, "category", "categories", "category_names", "department")),
        "content_hash": hashlib.sha1(json.dumps(raw, sort_keys=True, default=str).encode()).hexdigest(),
        "raw_json": json.dumps(raw, ensure_ascii=False, sort_keys=True, default=str),
    }
    rec.update(derive(rec))
    return rec


def flyer_title(name: str, merchant: str) -> str:
    return name if merchant.lower() in name.lower() else f"{merchant} {name}".strip()


def parse_flyer(fl: dict, region: str, postal: str) -> dict | None:
    fid, merchant = first(fl, "id"), clean(first(fl, "merchant", "merchant_name"))
    if fid is None or not merchant:
        return None
    name = clean(first(fl, "name")) or ""
    url = api_link(fl)
    return {
        "source_flyer_id": str(fid), "merchant": merchant,
        "source_merchant_id": None if first(fl, "merchant_id") is None else str(fl["merchant_id"]),
        "logo_url": first(fl, "merchant_logo", "logo_url", "merchant_logo_url"),
        "name": name, "categories": fl.get("categories"),
        "valid_from": to_utc(fl.get("valid_from")), "valid_to": to_utc(fl.get("valid_to"), end_of_day=True),
        "flyer_url": url or site_url("flyer", fid, flyer_title(name, merchant), region, postal),
        "link_source": "api" if url else "constructed",
        "raw_json": json.dumps(fl, ensure_ascii=False, sort_keys=True, default=str),
    }


def flyer_categories(fl: dict) -> list[str]:
    c = fl.get("categories")
    if isinstance(c, str):
        return [x.strip() for x in c.split(",") if x.strip()]
    return [str(x).strip() for x in c] if isinstance(c, list) else []


# --------------------------------------------------------------------------- #
# Database
# --------------------------------------------------------------------------- #
def connect(path: str) -> sqlite3.Connection:
    if sqlite3.sqlite_version_info < (3, 24):
        raise SystemExit(f"SQLite >= 3.24 is required for upserts (found {sqlite3.sqlite_version})")
    conn = sqlite3.connect(path, timeout=60)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 60000")
    if path != ":memory:":
        conn.execute("PRAGMA journal_mode = WAL")
        conn.execute("PRAGMA synchronous = NORMAL")
    conn.executescript(SCHEMA)
    conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
    conn.commit()
    return conn


class AlreadyRunning(Exception):
    pass


@contextlib.contextmanager
def single_instance(db_path: str):
    if fcntl is None or db_path == ":memory:":
        yield
        return
    fh = open(db_path + ".lock", "w")
    try:
        fcntl.flock(fh, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        fh.close()
        raise AlreadyRunning()
    try:
        yield
    finally:
        fcntl.flock(fh, fcntl.LOCK_UN)
        fh.close()


def upsert_location(conn, postal: str, region: str) -> int:
    conn.execute(
        "INSERT INTO locations (postal_code, region_slug, last_fetched_at) VALUES (?,?,?) "
        "ON CONFLICT(postal_code) DO UPDATE SET region_slug=excluded.region_slug, last_fetched_at=excluded.last_fetched_at",
        (postal, region or None, now_str()))
    return conn.execute("SELECT id FROM locations WHERE postal_code=?", (postal,)).fetchone()[0]


def upsert_flyer(conn, f: dict, run_id: int) -> int:
    conn.execute(
        "INSERT INTO merchants (name, source_merchant_id, logo_url) VALUES (?,?,?) ON CONFLICT(name) DO UPDATE SET "
        "source_merchant_id=COALESCE(excluded.source_merchant_id, merchants.source_merchant_id), "
        "logo_url=COALESCE(excluded.logo_url, merchants.logo_url)",
        (f["merchant"], f["source_merchant_id"], f["logo_url"]))
    mid = conn.execute("SELECT id FROM merchants WHERE name=?", (f["merchant"],)).fetchone()[0]
    now = now_str()
    conn.execute(
        "INSERT INTO flyers (source_flyer_id, merchant_id, name, categories_json, valid_from, valid_to, flyer_url, "
        "link_source, first_seen_at, last_seen_at, first_seen_run_id, last_seen_run_id, raw_json) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(source_flyer_id) DO UPDATE SET merchant_id=excluded.merchant_id, "
        "name=excluded.name, categories_json=excluded.categories_json, valid_from=excluded.valid_from, "
        "valid_to=excluded.valid_to, flyer_url=COALESCE(flyers.flyer_url, excluded.flyer_url), "
        "link_source=COALESCE(flyers.link_source, excluded.link_source), last_seen_at=excluded.last_seen_at, "
        "last_seen_run_id=excluded.last_seen_run_id, raw_json=excluded.raw_json",
        (f["source_flyer_id"], mid, f["name"], json.dumps(f["categories"], ensure_ascii=False), f["valid_from"],
         f["valid_to"], f["flyer_url"], f["link_source"], now, now, run_id, run_id, f["raw_json"]))
    return conn.execute("SELECT id FROM flyers WHERE source_flyer_id=?", (f["source_flyer_id"],)).fetchone()[0]


def sync_items(conn, flyer_db_id: int, items: list[dict], run_id: int) -> tuple[int, int]:
    """Make the DB copy of this flyer match the response: upsert everything, drop items no longer listed."""
    now = now_str()
    rows = [{**it, "flyer_id": flyer_db_id, "first_seen_at": now, "last_seen_at": now, "updated_at": now,
             "first_seen_run_id": run_id, "last_seen_run_id": run_id} for it in items]
    conn.executemany(UPSERT_ITEM, rows)
    existing = {r[0] for r in conn.execute("SELECT source_item_id FROM items WHERE flyer_id=?", (flyer_db_id,))}
    stale = existing - {it["source_item_id"] for it in items}
    conn.executemany("DELETE FROM items WHERE flyer_id=? AND source_item_id=?", [(flyer_db_id, s) for s in stale])
    conn.execute("UPDATE flyers SET item_count=?, items_fetched_at=? WHERE id=?", (len(items), now, flyer_db_id))
    return len(rows), len(stale)


# --------------------------------------------------------------------------- #
# Run
# --------------------------------------------------------------------------- #
def parse_locations(values: list[str]) -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []
    for v in values:
        postal, _, region = v.partition(":")
        postal = postal.replace(" ", "").upper()
        if not POSTAL_RE.match(postal):
            raise SystemExit(f"Invalid postal code in --location '{v}' (expected e.g. K1N6E2 or K1N6E2:ottawa-on)")
        out.append((postal, region.strip().lower()))
    return out


def flyer_is_current(valid_from: str | None, valid_to: str | None) -> bool:
    if valid_to and valid_to < now_str():
        return False
    if valid_from and valid_from > now_str(timedelta(days=1)):
        return False
    return True


def run(args, conn: sqlite3.Connection, session, progress: Callable[[dict], None] | None = None) -> int:
    conn.execute("INSERT INTO fetch_runs (started_at) VALUES (?)", (now_str(),))
    run_id = conn.execute("SELECT last_insert_rowid()").fetchone()[0]
    conn.commit()
    stats = {"listed": 0, "fetched": 0, "written": 0, "removed": 0, "errors": 0}
    notes: list[str] = []
    done_this_run: dict[str, int] = {}
    stores = {s.strip().lower() for s in args.stores.split(",")} if args.stores else None
    selected_flyers = set(args.flyer_id) if getattr(args, "flyer_id", None) is not None else None
    want_cat = (args.category or "").strip().lower()

    def report(stage: str, message: str, merchant: str | None = None) -> None:
        if progress is not None:
            try:
                progress({"stage": stage, "message": message[:240], "current_store": merchant[:100] if merchant else None,
                          "flyers_fetched": stats["fetched"], "items_written": stats["written"],
                          "items_removed": stats["removed"], "errors": stats["errors"]})
            except Exception:
                # Status reporting must never change ingest success or stored flyer facts.
                log.warning("Could not report ingest progress", exc_info=True)

    def problem(msg: str) -> None:
        stats["errors"] += 1
        notes.append(msg)
        log.error(msg)

    for postal, region in parse_locations(args.location):
        log.info("Location %s (%s)", postal, region or "no region")
        report("listing", f"Fetching the flyer list for {postal}.")
        try:
            data = fetch_flyers(session, postal)
        except Exception as e:
            problem(f"{postal}: could not list flyers: {e}")
            report("fetch_error", f"Could not fetch the flyer list for {postal}; continuing.")
            continue
        with conn:
            loc_id = upsert_location(conn, postal, region)

        for fl in data["flyers"]:
            if not isinstance(fl, dict):
                continue
            if selected_flyers is not None and str(fl.get("id")) not in selected_flyers:
                continue
            if stores and (fl.get("merchant") or "").lower() not in stores:
                continue
            if want_cat and want_cat not in {c.lower() for c in flyer_categories(fl)}:
                continue
            f = parse_flyer(fl, region, postal)
            if f is None:
                continue
            stats["listed"] += 1
            if not args.include_expired and (
                (f["valid_to"] and f["valid_to"] < now_str()) if selected_flyers is not None
                else not flyer_is_current(f["valid_from"], f["valid_to"])
            ):
                log.info("  skip expired/future flyer %s %s", f["merchant"], f["source_flyer_id"])
                continue
            sid = f["source_flyer_id"]
            try:
                if sid in done_this_run:                      # already fetched via another location
                    with conn:
                        conn.execute("INSERT INTO flyer_locations (flyer_id, location_id, last_seen_at) VALUES (?,?,?) "
                                     "ON CONFLICT(flyer_id, location_id) DO UPDATE SET last_seen_at=excluded.last_seen_at",
                                     (done_this_run[sid], loc_id, now_str()))
                    continue
                time.sleep(args.delay)
                report("fetching", f"Fetching {f['merchant']} flyer.", f["merchant"])
                raw_items = fetch_items(session, sid)
                items, seen = [], set()
                for raw in raw_items:
                    if not isinstance(raw, dict):
                        continue
                    rec = build_item(raw, f, region, postal)
                    if rec["source_item_id"] in seen:
                        continue
                    seen.add(rec["source_item_id"])
                    items.append(rec)
                with conn:
                    flyer_db_id = upsert_flyer(conn, f, run_id)
                    prev = conn.execute("SELECT COUNT(*) FROM items WHERE flyer_id=?", (flyer_db_id,)).fetchone()[0]
                    conn.execute("INSERT INTO flyer_locations (flyer_id, location_id, last_seen_at) VALUES (?,?,?) "
                                 "ON CONFLICT(flyer_id, location_id) DO UPDATE SET last_seen_at=excluded.last_seen_at",
                                 (flyer_db_id, loc_id, now_str()))
                    if not items and prev:
                        problem(f"{f['merchant']} #{sid}: API returned 0 items but {prev} are stored; kept stored data")
                    else:
                        w, r = sync_items(conn, flyer_db_id, items, run_id)
                        stats["written"] += w
                        stats["removed"] += r
                done_this_run[sid] = flyer_db_id
                stats["fetched"] += 1
                log.info("  %-14s flyer %s: %d items", f["merchant"], sid, len(items))
                report("saved", f"Fetched {f['merchant']} flyer: {len(items)} items processed.", f["merchant"])
            except Exception as e:
                problem(f"{f['merchant']} flyer {sid}: {e}")
                report("fetch_error", f"Could not fetch {f['merchant']} flyer; continuing.", f["merchant"])

    if args.keep_days:
        with conn:
            n = conn.execute("DELETE FROM flyers WHERE valid_to IS NOT NULL AND valid_to < ?",
                             (now_str(timedelta(days=-args.keep_days)),)).rowcount
        if n:
            log.info("Pruned %d flyer(s) expired more than %d days ago", n, args.keep_days)

    status = "failed" if stats["fetched"] == 0 else ("partial" if stats["errors"] else "ok")
    with conn:
        conn.execute("UPDATE fetch_runs SET finished_at=?, status=?, flyers_listed=?, flyers_fetched=?, items_written=?, "
                     "items_removed=?, error_count=?, notes=? WHERE id=?",
                     (now_str(), status, stats["listed"], stats["fetched"], stats["written"], stats["removed"],
                      stats["errors"], "\n".join(notes[:50]) or None, run_id))
    summarize(conn, run_id)
    log.info("Run %d finished: %s %s", run_id, status, stats)
    report("complete", f"Ingest {status}: {stats['fetched']} flyers fetched, {stats['written']} items saved, {stats['errors']} errors.")
    return {"ok": 0, "partial": 1, "failed": 2}[status]


def summarize(conn: sqlite3.Connection, run_id: int | None = None) -> None:
    where, params = ("WHERE last_seen_run_id=?", (run_id,)) if run_id else ("", ())
    total = conn.execute(f"SELECT COUNT(*) FROM items {where}", params).fetchone()[0]
    if not total:
        return
    for col in ("category", "storage"):
        rows = conn.execute(f"SELECT {col}, COUNT(*) n FROM items {where} GROUP BY {col} ORDER BY n DESC", params).fetchall()
        log.info("By %s: %s", col, ", ".join(f"{r[0]}={r[1]}" for r in rows))
    unc = conn.execute(f"SELECT COUNT(*) FROM items {where} {'AND' if where else 'WHERE'} category='uncategorized'",
                       params).fetchone()[0]
    log.info("Uncategorized: %d/%d (%.0f%%)", unc, total, 100 * unc / total)
    if unc / total > 0.3:
        log.warning("Over 30%% uncategorized - consider extending CATEGORY_RULES (see --dry-run / --reclassify)")


def reclassify(conn: sqlite3.Connection) -> None:
    """Re-derive every derived column from stored verbatim fields; no network."""
    cols = ("name", "brand", "description", "source_category", "price", "pre_price_text", "post_price_text", "sale_story")
    n = 0
    with conn:
        for row in conn.execute(f"SELECT id, {', '.join(cols)} FROM items").fetchall():
            d = derive({c: row[c] for c in cols})
            conn.execute(
                "UPDATE items SET category=:category, category_basis=:category_basis, category_rule=:category_rule, "
                "category_confidence=:category_confidence, category_note=:category_note, storage=:storage, "
                "storage_basis=:storage_basis, calc_unit_price=:calc_unit_price, calc_unit=:calc_unit, "
                "calc_basis=:calc_basis, price_display=:price_display WHERE id=:id", {**d, "id": row["id"]})
            n += 1
    log.info("Re-derived %d items", n)
    summarize(conn)


# --------------------------------------------------------------------------- #
# Self-test (offline)
# --------------------------------------------------------------------------- #
SELFTEST = [  # name, [post_price_text], expected category, expected storage
    ("Chicken Thighs", "lb", "meat", "fresh"), ("Boneless Skinless Chicken Breasts", "", "meat", "fresh"),
    ("Breaded Chicken Nuggets 800 g", "", "prepared_meals", "frozen"), ("Frozen Chicken Breasts 2.5 kg", "", "meat", "frozen"),
    ("Fish Sticks", "", "prepared_meals", "frozen"), ("Atlantic Salmon Fillets", "", "seafood", "unknown"),
    ("Orange Juice 1.75 L", "", "beverages", "unknown"), ("Potato Chips 235 g", "", "snacks_sweets", "shelf_stable"),
    ("Diced Tomatoes 796 mL", "", "canned_jarred", "shelf_stable"), ("Frozen Green Peas 750 g", "", "produce", "frozen"),
    ("Bananas", "lb", "produce", "fresh"), ("Basmati Rice 8 kg", "", "pantry", "shelf_stable"),
    ("Peanut Butter 1 kg", "", "pantry", "shelf_stable"), ("Large Eggs dozen", "", "dairy_eggs", "fresh"),
    ("Cheddar Cheese 400 g", "", "dairy_eggs", "fresh"), ("Men's Fleece Jacket", "", "apparel", "unknown"),
    ("Paper Towels 6 rolls", "", "household", "unknown"), ("Pizza Sauce 680 mL", "", "canned_jarred", "shelf_stable"),
    ("Pepperoni Pizza", "", "prepared_meals", "frozen"), ("Salad Dressing 475 mL", "", "pantry", "shelf_stable"),
    ("Mystery Gadget", "", "uncategorized", "unknown"), ("Never Frozen Chicken Wings", "", "meat", "fresh"),
]


def selftest() -> int:
    bad = 0
    for name, post, cat, stor in SELFTEST:
        d = derive({"name": name, "price": 1.0, "post_price_text": post})
        ok = (d["category"], d["storage"]) == (cat, stor)
        bad += not ok
        print(f"{'ok  ' if ok else 'FAIL'} {name:<36} -> {d['category']:<19} {d['storage']:<13} "
              f"({d['category_confidence']}, {d['storage_basis']})" + ("" if ok else f"   expected {cat}/{stor}"))
    print(f"\n{len(SELFTEST) - bad}/{len(SELFTEST)} passed")
    return 1 if bad else 0


# --------------------------------------------------------------------------- #
# CLI
# --------------------------------------------------------------------------- #

def cleanup_data(
    db_path: str,
    backup_dir: Path,
    *,
    expired_days: int | None = None,
    expected: str | None = None,
    protected: set[tuple[str, str]] | Callable[[], set[tuple[str, str]]] | None = None,
) -> dict:
    """Preview or transactionally remove exact duplicates/old flyers, using the ingest writer lock.

    A supplied preview fingerprint authorizes removal. This does not fetch data or
    change external schedules. Source IDs with shared corrections are never deduplicated.
    """
    import uuid
    from grocery_pipeline.common.db import compact_live, database_bytes

    if expired_days not in (None, 30, 90, 180, 365):
        raise ValueError("Choose a supported retention period.")
    cutoff = (datetime.now(timezone.utc) - timedelta(days=expired_days or 0)).date().isoformat()
    ignored = {
        "id",
        "source_item_id",
        "content_hash",
        "raw_json",
        "first_seen_at",
        "last_seen_at",
        "updated_at",
        "first_seen_run_id",
        "last_seen_run_id",
    }
    with single_instance(db_path):
        protected = protected() if callable(protected) else (protected or set())
        conn = sqlite3.connect(
            Path(db_path).resolve().as_uri() + ("?mode=rw" if expected else "?mode=ro"), uri=True, timeout=5
        )
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("PRAGMA foreign_keys=ON")
            conn.execute("BEGIN IMMEDIATE" if expected else "BEGIN")
            expired = []
            if expired_days is not None:
                expired = [
                    r[0]
                    for r in conn.execute(
                        "SELECT f.id FROM flyers f WHERE date(f.valid_to)<date(?) AND NOT EXISTS "
                        "(SELECT 1 FROM items i WHERE i.flyer_id=f.id AND "
                        "(date(COALESCE(i.valid_to,f.valid_to)) IS NULL OR "
                        "date(COALESCE(i.valid_to,f.valid_to))>=date(?))) ORDER BY f.id",
                        (cutoff, cutoff),
                    )
                ]
            groups = {}
            rows = conn.execute(
                "SELECT i.*, f.source_flyer_id FROM items i JOIN flyers f ON f.id=i.flyer_id ORDER BY i.id"
            ).fetchall()
            expired_set = set(expired)
            expired_items = 0
            evidence = []
            for row in rows:
                data = dict(row)
                if row["flyer_id"] in expired_set:
                    expired_items += 1
                    evidence.append(data)
                    continue
                if not row["name"] or row["price"] is None:
                    continue
                try:
                    raw = json.loads(row["raw_json"]) if row["raw_json"] else None
                    if not isinstance(raw, dict):
                        continue
                    raw = {k: v for k, v in raw.items() if k != "id"}
                except (TypeError, ValueError):
                    continue
                signature = json.dumps(
                    {**{k: v for k, v in data.items() if k not in ignored}, "source_payload": raw},
                    sort_keys=True,
                )
                groups.setdefault(signature, []).append(data)
            duplicates = []
            for group in groups.values():
                if len(group) < 2 or any(
                    (r["source_flyer_id"], r["source_item_id"]) in protected for r in group
                ):
                    continue
                duplicates.extend(r["id"] for r in group[1:])
                evidence.extend(group)
            flyer_evidence = [
                dict(row)
                for row in conn.execute("SELECT * FROM flyers ORDER BY id")
                if row["id"] in expired_set
            ]
            fingerprint = hashlib.sha256(
                json.dumps(
                    {
                        "expired_days": expired_days,
                        "cutoff": cutoff if expired_days else None,
                        "duplicates": duplicates,
                        "expired": flyer_evidence,
                        "items": evidence,
                    },
                    sort_keys=True,
                ).encode()
            ).hexdigest()
            result = {
                "fingerprint": fingerprint,
                "duplicates": len(duplicates),
                "expiredFlyers": len(expired),
                "expiredItems": expired_items,
                "totalItems": len(duplicates) + expired_items,
                "expiredDays": expired_days,
                "cutoff": cutoff if expired_days else None,
            }
            if expected is None:
                return result
            if expected != fingerprint:
                raise ValueError("Data changed since the preview. Preview again before removing anything.")
            if not result["totalItems"] and not expired:
                return {**result, "removed": True, "backupCreated": False}
            before = database_bytes(Path(db_path).resolve())
            backup_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
            backup_path = backup_dir / (str(uuid.uuid4()) + ".db")
            # BEGIN IMMEDIATE prevents another SQLite writer changing the preview while
            # a separate read connection takes a consistent pre-cleanup backup.
            try:
                with contextlib.closing(
                    sqlite3.connect(Path(db_path).resolve().as_uri() + "?mode=ro", uri=True)
                ) as source:
                    backup = sqlite3.connect(backup_path)
                    try:
                        source.backup(backup)
                        if backup.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                            raise ValueError("Backup validation failed.")
                    finally:
                        backup.close()
                with backup_path.open("rb") as handle:
                    os.fsync(handle.fileno())
                for item_id in duplicates:
                    conn.execute("DELETE FROM items WHERE id=?", (item_id,))
                for flyer_id in expired:
                    conn.execute("DELETE FROM flyers WHERE id=?", (flyer_id,))
                duplicate_set = set(duplicates)
                changed_flyers = {r["flyer_id"] for r in evidence if r["id"] in duplicate_set}
                for flyer_id in changed_flyers:
                    conn.execute(
                        "UPDATE flyers SET item_count=(SELECT COUNT(*) FROM items WHERE flyer_id=?) WHERE id=?",
                        (flyer_id, flyer_id),
                    )
                if conn.execute("PRAGMA foreign_key_check").fetchall():
                    raise ValueError("Cleanup validation failed.")
                conn.commit()
            except Exception:
                conn.rollback()
                raise
            log.info(
                "Flyer cleanup removed %d duplicates and %d expired flyers; backup %s",
                len(duplicates),
                len(expired),
                backup_path,
            )
            return {
                **result,
                "removed": True,
                "backupCreated": True,
                **compact_live(conn, Path(db_path).resolve(), before),
            }
        finally:
            conn.rollback()
            conn.close()

def remove_updates(db_path: str, backup_dir: Path, run_ids: list[int], expected: str | None = None, *, cascade=None) -> dict:
    """Remove remaining source data belonging to one fetch run, preserving newer upserts."""
    from grocery_pipeline.common.db import cleanup_backup, digest, compact_live, database_bytes

    if (
        not run_ids
        or len(run_ids) > 100
        or any(type(value) is not int or value < 1 for value in run_ids)
        or len(set(run_ids)) != len(run_ids)
    ):
        raise ValueError("Select up to 100 unique flyer updates.")
    run_ids = sorted(run_ids)
    marks = ",".join("?" for _ in run_ids)
    with single_instance(db_path):
        conn = sqlite3.connect(
            Path(db_path).resolve().as_uri() + ("?mode=rw" if expected else "?mode=ro"), uri=True, timeout=5
        )
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("PRAGMA foreign_keys=ON")
            conn.execute("BEGIN IMMEDIATE" if expected else "BEGIN")
            runs = [
                dict(row)
                for row in conn.execute(
                    f"SELECT * FROM fetch_runs WHERE id IN ({marks}) ORDER BY id", run_ids
                )
            ]
            if len(runs) != len(run_ids):
                raise ValueError("A selected flyer update was already removed. Reload the data list.")
            if any(run["status"] == "running" for run in runs):
                raise ValueError("A selected flyer update is still running.")
            items = [
                dict(row)
                for row in conn.execute(
                    f"SELECT * FROM items WHERE last_seen_run_id IN ({marks}) ORDER BY id", run_ids
                )
            ]
            flyers = [
                dict(row)
                for row in conn.execute(
                    f"SELECT f.* FROM flyers f WHERE f.last_seen_run_id IN ({marks}) AND NOT EXISTS "
                    f"(SELECT 1 FROM items i WHERE i.flyer_id=f.id AND (i.last_seen_run_id IS NULL OR i.last_seen_run_id NOT IN ({marks}))) ORDER BY f.id",
                    [*run_ids, *run_ids],
                )
            ]
            fingerprint = digest({"runs": runs, "items": items, "flyers": flyers})
            result = {
                "targets": [{"dataset": "flyers", "id": value} for value in run_ids],
                "entries": len(run_ids),
                "fingerprint": fingerprint,
                "items": len(items),
                "flyers": len(flyers),
                "comparisons": 0,
                "archived": 0,
                "historyOnly": not items and not flyers,
            }
            if len(run_ids) == 1:
                result["target"] = result["targets"][0]
            if cascade:
                result = cascade(conn, result)
                fingerprint = result["fingerprint"]
            if expected is None:
                return result
            if expected != fingerprint:
                raise ValueError("Data changed since the preview. Review this update again.")
            before = database_bytes(Path(db_path).resolve())
            cleanup_backup(Path(db_path).resolve(), backup_dir, "flyers")
            if cascade:
                cascade(conn, result, apply=True)
            affected = {row["flyer_id"] for row in items}
            conn.execute(f"DELETE FROM items WHERE last_seen_run_id IN ({marks})", run_ids)
            for flyer in flyers:
                conn.execute("DELETE FROM flyers WHERE id=?", (flyer["id"],))
            for flyer_id in affected - {row["id"] for row in flyers}:
                conn.execute(
                    "UPDATE flyers SET item_count=(SELECT COUNT(*) FROM items WHERE flyer_id=?) WHERE id=?",
                    (flyer_id, flyer_id),
                )
            conn.execute(f"DELETE FROM fetch_runs WHERE id IN ({marks})", run_ids)
            if conn.execute("PRAGMA foreign_key_check").fetchall():
                raise ValueError("Removal validation failed.")
            conn.commit()
            return {
                **result,
                "removed": True,
                "backupCreated": True,
                **compact_live(conn, Path(db_path).resolve(), before),
            }
        finally:
            conn.rollback()
            conn.close()


def remove_update(db_path: str, backup_dir: Path, run_id: int, expected: str | None = None) -> dict:
    return remove_updates(db_path, backup_dir, [run_id], expected)


def compact_flyer_storage(db_path: str) -> dict:
    """Reclaim existing free pages without removing any source records."""
    from grocery_pipeline.common.db import compact_live

    with single_instance(db_path):
        conn = sqlite3.connect(Path(db_path).resolve().as_uri() + "?mode=rw", uri=True, timeout=5)
        try:
            return compact_live(conn, Path(db_path).resolve())
        finally:
            conn.close()


def clear_flyer_data(db_path: str, backup_dir: Path, expected: str | None = None, *, cascade=None) -> dict:
    """Clear imported flyer data while retaining the schema and curated seeds."""
    from grocery_pipeline.common.db import cleanup_backup, compact_live, database_bytes, dataset_fingerprint

    tables = {
        "items": "id",
        "flyer_locations": "flyer_id,location_id",
        "flyers": "id",
        "merchants": "id",
        "locations": "id",
        "fetch_runs": "id",
    }
    with single_instance(db_path):
        conn = sqlite3.connect(
            Path(db_path).resolve().as_uri() + ("?mode=rw" if expected else "?mode=ro"), uri=True, timeout=5
        )
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("PRAGMA foreign_keys=ON")
            conn.execute("BEGIN IMMEDIATE" if expected else "BEGIN")
            if conn.execute("SELECT 1 FROM fetch_runs WHERE status='running'").fetchone():
                raise ValueError(
                    "A flyer update is still marked as running. Resolve it before clearing data."
                )
            fingerprint, counts = dataset_fingerprint(conn, tables)
            result = {
                "fingerprint": fingerprint,
                "entries": counts["fetch_runs"],
                "metadataRecords": counts["merchants"] + counts["locations"] + counts["flyer_locations"],
                "items": counts["items"],
                "flyers": counts["flyers"],
                "comparisons": 0,
                "archived": 0,
                "historyOnly": not counts["items"] and not counts["flyers"],
            }
            if cascade:
                result = cascade(conn, result)
                fingerprint = result["fingerprint"]
            if expected is None:
                return result
            if fingerprint != expected:
                raise ValueError("Flyer data changed. Review again.")
            before = database_bytes(Path(db_path).resolve())
            cleanup_backup(Path(db_path).resolve(), backup_dir, "flyers")
            if cascade:
                cascade(conn, result, apply=True)
            for table in tables:
                conn.execute(f"DELETE FROM {table}")
            conn.commit()
            return {
                **result,
                "removed": True,
                "backupCreated": True,
                **compact_live(conn, Path(db_path).resolve(), before),
            }
        finally:
            conn.rollback()
            conn.close()


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="Fetch Flipp flyers into SQLite (weekly cron job).")
    p.add_argument("--db", default=os.environ.get("FLYER_DB", "flyers.db"), help="SQLite path (env FLYER_DB)")
    p.add_argument("--location", action="append", default=None,
                   help="POSTAL[:region-slug], repeatable, e.g. K1N6E2:ottawa-on (env FLYER_LOCATIONS, comma-separated)")
    p.add_argument("--stores", help="only these merchants, comma-separated (default: all)")
    p.add_argument("--flyer-id", action="append", default=None,
                   help="only this source flyer ID; repeatable (default: all eligible flyers)")
    p.add_argument("--category", default="Groceries", help='flyer category to keep (default Groceries; "" = all)')
    p.add_argument("--include-expired", action="store_true", help="also fetch flyers outside their valid dates")
    p.add_argument("--delay", type=float, default=1.0, help="seconds between item requests (default 1.0)")
    p.add_argument("--keep-days", type=int, default=0, help="delete flyers expired more than N days ago (0 = keep all)")
    p.add_argument("--dry-run", action="store_true", help="use an in-memory DB, fetch and classify, print summary")
    p.add_argument("--reclassify", action="store_true", help="re-derive categories/storage/unit prices from stored data")
    p.add_argument("--selftest", action="store_true", help="run offline checks of the classification rules")
    p.add_argument("--log-file", help="also log to this file")
    p.add_argument("--progress-json", action="store_true", help="emit structured progress events on stdout for a background worker")
    p.add_argument("-v", "--verbose", action="store_true")
    args = p.parse_args(argv)

    handlers: list[logging.Handler] = [logging.StreamHandler()]
    if args.log_file:
        handlers.append(logging.FileHandler(args.log_file))
    logging.basicConfig(level=logging.DEBUG if args.verbose else logging.INFO, handlers=handlers, force=True,
                        format="%(asctime)s %(levelname)-7s %(message)s")

    if args.selftest:
        return selftest()
    db_path = ":memory:" if args.dry_run else args.db
    try:
        with single_instance(db_path):
            conn = connect(db_path)
            if args.reclassify:
                reclassify(conn)
                return 0
            args.location = args.location or [v for v in os.environ.get("FLYER_LOCATIONS", "").split(",") if v.strip()]
            if not args.location:
                p.error("provide at least one --location (or set FLYER_LOCATIONS)")
            def progress(event: dict) -> None:
                print(json.dumps({"event": "flyer_progress", **event}, ensure_ascii=False), flush=True)
            result = run(args, conn, make_session(), progress if args.progress_json else None)
            conn.close()
            if result in (0, 1) and os.environ.get("BENCHMARK_AFTER_INGEST", "1") != "0":
                try:
                    from dataclasses import replace
                    from grocery_pipeline.common.config import Config
                    from grocery_pipeline.jobs import execute
                    config = Config.env()
                    config = replace(config, flyer=Path(db_path).resolve(),
                                     statscan=Path(os.environ.get("STATSCAN_DB", Path(db_path).resolve().parent / "statscan.db")),
                                     benchmark=Path(os.environ.get("BENCHMARK_DB", Path(db_path).resolve().parent / "benchmark.db")))
                    if config.statscan.exists():
                        log.info("Benchmark: %s", execute(config, "matcher"))
                except Exception as error:
                    log.warning("Flyers saved; benchmark matching failed (rerun separately): %s", error)
            return result
    except AlreadyRunning:
        log.error("Another flyer_ingest run holds the lock for %s; exiting.", db_path)
        return 3


if __name__ == "__main__":
    sys.exit(main())
