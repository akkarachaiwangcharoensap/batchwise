# Matching and comparison

The matcher favors precision over coverage. It considers food items with high/medium existing category confidence and compatible canonical units when quantities are known. Missing quantity can yield an identity-only suggestion, labelled not comparable until the user supplies explicit quantity evidence. Unknown categories and non-food products remain unmatched. Every decision has an explanation.

Tokens preserve decisive qualifiers, including meat cut/species, fat percentage, organic/lactose-free, and frozen/canned state. Brand fields and a short maintained private-label list are removed. StatCan identity tokens must all be present, categories and unit dimensions must agree, and restrictive modifiers must agree. Equal token identities score 0.90 (high); additional nonspecific tokens score 0.85 (tentative low). A winner needs a 0.10 margin; ambiguous ties remain unmatched. Milk 1/2/4 L series require the exact package size. Canned/prepared pasta evidence disqualifies the dry/fresh pasta benchmark. This intentionally simpler scoring replaces the plan's proposed weighted score; it is deterministic, inspectable and covered by hand-labelled cases. Scores are evidence bands, not calibrated probabilities.

Curated overrides always decide identity last, but cannot override numeric safety checks. In `data/curated/overrides.json`, aliases map an inflected token to its canonical token. `overrides` entries contain exactly one selector (`item_key`, `source_item_id`, or exact case-insensitive `name`), `kind` (`force_match` or `force_no_match`), a nonempty `reason`, and `product_id` for force-match. Product IDs are strings from the StatCan product dimension. Duplicate selectors (case-insensitive for names) and unknown product IDs fail the build. Specific item keys take precedence over source item IDs, which take precedence over names. Seed changes invalidate matches; seeds survive all DB rebuilds.

Example:

```json
{
  "kind": "force_no_match",
  "source_item_id": "123456",
  "reason": "Offer combines several unrelated products"
}
```

Run `python -m grocery_pipeline match` after editing seeds. Inspect `python -m grocery_pipeline status`, the item page explanation, and `matches` / `comparisons` in a read-only SQLite client. Use the item editor for runtime listing selections. Permanent curated matcher corrections are reviewed edits to this seed.

Price bases are dollars per 100 g, per 100 mL, or each. Shared legacy conversion factors are preserved (lb=453.592 g, oz=28.3495 g, explicit fl oz=29.5735 mL); 1 kg and 1 L prices divide by ten, a dozen divides by twelve, and an explicit package divides by its canonical quantity. Bare ounce means mass, never an inferred fluid ounce. No density or mass-to-count conversion is assumed. StatCan's UOM is Dollars; quantities are extracted from the product label, not UOM.

Decimal-comma quantities, ranges, slash-separated sizes and alternative-product offers are rejected for numeric comparison. The original flyer calculations remain visible with their original labels; the benchmark section explains why unsafe calculations were excluded. No explicit package/count/per-unit evidence means not comparable. Multi-buy arithmetic retains the existing calculation and conditional labeling. Detected member terms/limits/multi-buy conditions, stale observations and cautionary quality flags are excluded from default savings views. Undetected image-only conditions remain a limitation.

Comparison status is fixed: below/near/above benchmark, not comparable, or no benchmark. Signed percentage is `(flyer - benchmark) / benchmark * 100`; near is inclusive ±3%, configurable. Source averages are not regular-only prices: StatCan includes sales and promotions. Differences are calculations, not claims of guaranteed savings or the best available deal.

An explicit postal filter selects province; otherwise a single province shared by flyer locations wins, with Canada for ambiguity. Unsupported territorial aggregates fall back nationally; Whitehorse and Yellowknife remain city observations in detail. Province-to-national fallback uses the same reference month. History contains monthly observations; missing periods are gaps. Product composition can change, so this is not a pure inflation chart. Month selection never postdates flyer start; latest applicable release month is used, and values older than 120 days are flagged.

The hand-labelled cases in `tests/fixtures/golden.json` include bilingual flyer titles, expected matches and expected exclusions. Add real near misses with independently reviewed expected IDs. Run `python -m pytest -s tests/test_pipeline.py::test_golden_precision` to measure fixture precision (correct predictions divided by positive predictions) and coverage (predictions divided by all cases). The worker also runs these cases with exact overrides disabled to check automatic matching. Separate tests exercise the shipped overrides and quantity guards. Report production coverage separately.

## Listing selections and custom references

Runtime selections are separate from curated matcher overrides. The item editor
lets a user choose/remove a StatCan or custom reference, label an approximate
relationship and enter compatible quantity evidence. Shared listing selections
and comparison settings are stored in `USER_DB`, keyed to source evidence and
geography/generation. They affect Browse, comparison filters, sorting and item
views. They do not rewrite source databases or become curated high-confidence
matches automatically. Earlier profile-specific choices remain supported until
a shared selection supersedes them.

A custom reference library is private to its browser profile. Selecting one on
a listing shares only that selected snapshot. After eligible analysis, automatic
custom suggestions use the current profile's compatible library entries and
remain approximate estimates. Ambiguous/tied identities stay unmatched.

Analyzed produce offers use `data/curated/produce-reference-aliases.json` for
Custom references. Its `title_terms` translate whole expressions such as
“pommes de terre” before tokenization. Its `aliases` translate individual
tokens after normalization. Both halves of a bilingual title must agree.
A mini cucumber can therefore match a mini cucumber reference while the
reviewed listings stay excluded from the StatCan per-cucumber comparison.

Valid reference previews can calculate an assumed unit basis where a product
identity is known but numeric source quantity is absent. They retain an explicit
assumption label and do not invent source quantity evidence. Unsafe or conditional
offers are excluded from automatic previews. The Price vs average filter resolves
the active selection/preview before pagination, including profile-specific custom
defaults. Below/above use the actual percentage sign independently of the near band.

Cached comparisons remain withheld until source freshness is verified. Internal
canonical price fields remain backward compatible; display uses the published
series quantity or compatible per-kg/per-lb units. See the
[user guide](USER_GUIDE.md#price-comparisons) and [API reference](API.md).

The separate Price trends shopping-reference list selects published Statistics
Canada products directly. It does not run the flyer matcher or imply a
high-confidence match to a product in a store. Its prices use the exact selected
region and month, with unavailable or unusable observations left empty; **Latest
available** may use different reference months for different products. Check the
product, package basis and date when comparing a store price yourself.

## Clarification reference requests

A submitted product description can replace the listing’s price reference after
its bound analysis job finishes. Explicit wording such as “Compare with pork
shoulder cuts” or `Reference: Mini cucumbers` sets a separate reference target;
reference-series quantities never become flyer quantities. Without an explicit
target, matching uses the corrected product name.

A read-only worker first checks the current Statistics Canada catalogue using
existing identity rules, qualifiers and compatible units. A unique compatible
saved custom reference from the submitting profile is the fallback. Duplicate
custom identities remain unresolved. These selections use approximate/manual
mapping labels; custom prices remain estimates. Missing flyer quantity preserves
the reference identity but withholds numeric comparisons.

Private intent metadata in `USER_DB.reference_replacements.clarification` binds
the job, clarification revision, shared choice, area, library and manual-field
snapshot. Only the chosen custom snapshot enters the shared listing selection.
Reconciliation is transactional and idempotent, and preserves newer edits. It
runs on recovery/profile reads so completion survives closing or reloading the
page. Missing, ambiguous, incompatible and unavailable references are reported
separately; no match never creates a new reference or price.
