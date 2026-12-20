# User guide

Batchwise helps you compare Canadian grocery flyer prices and plan your shop.
Teal marks primary actions and flyer values; blueberry marks navigation and
reference series. Comparison labels, units and sources explain the numbers.
The top navigation starts with **Browse**, **Flyers & analysis**, and
**Watchlist** on phones and desktop. On the narrowest screens, Watchlist
appears as **List**. Find Price trends, Your data, Settings, and How it works
under **More**. The Batchwise logo returns to Browse with your current filters.
Keyboard users can use **Skip to content** to pass the persistent navigation.

Selection buttons show an empty square when inactive and a checkmark when
selected, alongside a highlighted background. This applies to categories,
filters, units, months and watchlist groups. Saved-offer buttons show a checked
bookmark and **In your watchlist** on item pages. Active tabs have a shaded
background and underline; expandable controls show a changing arrow or Show/Hide
hint. Use Tab to focus controls and Space or Enter to activate buttons; use arrow
keys to move between tabs.

## Find grocery offers

Browse is `/`. Use **Search products** on any page. Typing shows suggestions;
choose an offer to open it, or press Enter/Search to apply the search with your
browsing filters retained. Arrow keys select suggestions and Escape closes them.
Press `/` outside an editable field to focus the header search. **Filter flyer products** on Browse uses
the same suggestions: choose an offer to open it, or press Enter/Search to narrow
the grid without changing the selected store, category or reference province.
Suggestions use stored flyer offers within the current browsing context; they do
not download products. Price trends has a separate Statistics Canada search.

Type products separated by commas directly in **Search products** or **Filter
flyer products**: `milk, eggs, chicken breast`. Each product becomes a removable
tag; names such as “chicken breast” stay together. Paste a comma-separated or
newline-separated list directly into either field. Hover over or focus the field
while typing to reveal **Create tag** in its suggestions, then click/tap it or
use Tab and Enter. Hovering reveals the action without changing your search.
Search up to 20 unique groceries, each up to 100 characters. Repeated names are
combined; invalid input stays available to edit. Quantities and synonyms are not
inferred. With existing tags, Enter/Search adds another grocery; arrow keys and
Enter still open a selected offer. With no tags, Enter/Search applies the normal
single-product query.

The grid shows offers matching any grocery. Each tag counts all matching offers
under your current filters, including offers beyond the loaded cards. Choose a
tag to focus on that grocery, or **All groceries** to restore the combined view.
An offer can match several tags but appears once in the combined grid. **No
matches** means no matching offers in the selected flyers; it does not establish
store inventory. **Review filters** opens the phone filter sheet or focuses the
desktop filters. Product dates still determine when an offer applies.

Tags stay in the URL and this browser session, including after opening an offer
and returning. They do not add groceries to your watchlist or durable saved
filters. **Clear** removes the tags while keeping other filters. Both search
fields add to existing tags. Choosing an offer suggestion still opens that exact
listing. Backspace in an empty Browse field focuses the last tag's removal
button; activate it to remove the grocery.

![Browse search suggestions within a retained flyer week](screenshots/browse-search.png)

Categories allow multiple selections. Filters appear beside the grid on desktop
and in a bottom sheet on phones. Store search narrows the store list; selected
stores remain visible. Source logos identify stores, with initials when artwork
is unavailable. Freshness illustrations accompany text labels and offer counts.
Selections apply immediately and remain in the URL and saved browsing preferences.
Hover or focus an information icon for a short explanation, or tap to keep it
open. Escape dismisses help first, then closes the phone filter sheet.

Category illustrations accompany the names and counts. When a flyer photo is
missing or cannot load, a generic category drawing appears in its place. Item
detail labels it **Product image unavailable**; the drawing does not show the
exact product or package. Real flyer images remain preferred when available.
Unknown categories use neutral artwork, and inferred category labels keep their
existing uncertainty indicators.

The same artwork appears on offer category badges, selected category filters,
saved offers, category-edit previews, source/change details and the categories
included in weekly analysis. Category names remain visible alongside the art,
including **manual** and **uncertain** qualifiers where applicable. Free-text
groceries keep their entered names without an invented category.

The **How it works** guide introduces finding offers, comparing prices and
planning a watchlist with three illustrated task cards. Expand **More tools &
features** for flyer history, editing, references, downloads, analysis and backups.

| Control                       | Meaning                                                                                      |
| ----------------------------- | -------------------------------------------------------------------------------------------- |
| Not Expired                   | Keeps offers with known end dates that have not passed. Upcoming offers can remain included. |
| Groceries                     | Hides recognized non-food items; uncertain items remain visible.                             |
| Confident categories          | Hides low-confidence category guesses.                                                       |
| Freshness stated in the flyer | Keeps only freshness labels explicitly stated in the flyer.                                  |
| Price vs average              | Any, Below average or Above average, using a valid comparison for the same quantity.         |
| Reference province            | Changes the monthly-average area without filtering flyer stores.                             |

Unit sorting compares only the chosen compatible unit. Open a product for its
image, source price, quantity evidence, explanation and similar offers elsewhere.

## Current and previous flyers

Shopping weeks run Thursday through Wednesday in Eastern time. **Current flyers**
includes stored offers overlapping this week, including ended or upcoming offers.
Labels identify those dates; the shopping-week grouping does not extend a sale.

**Previous flyers** starts with a week list. Choose **View week**, use the week
picker or move with **Newer week / Older week**. **All weeks** returns to the list.
The expiry-month option remains under **Other date options**. Choosing a week
clears the month, and choosing a month clears the week. Counts follow filters;
multiweek offers may appear in more than one week.

Week and filter links are bookmarkable. Opening an item and using Browse restores
filters, loaded results and scroll position. History contains retained expired
offers, not immutable snapshots of every ingestion or price revision. Deleted
and overwritten facts cannot be reconstructed here.

## Price comparisons

Browse badges show full-width price bars with the actual flyer and reference
amounts for the same unit, plus the percentage, source/unit and reference name. Short caution labels identify assumed prices, approximate matches, older
data, purchase terms or a region fallback. Click, tap or press Enter on a badge
to see both prices, region, reference month, confidence and full explanations.
An unresolved custom comparison says **Check details** and shows no percentage.
Offers without a usable comparison keep the grid uncluttered.

The comparison panel names the reference product and shows both prices for the
same amount, their calculated difference, region, month and confidence. Bars give
a visual comparison with numeric amounts and labels. Unknown quantities,
incompatible units and unsuitable matches have no numeric result.

![Item comparison with a shared quantity, reference month, region and confidence](screenshots/price-comparison.png)

Statistics Canada averages include sales and promotions. They are monthly
observations, not current offers or an inflation index. A below-average price
does not guarantee savings. Source flags and match confidence describe different
things. [Matching](MATCHING.md) explains the rules and limits.

**Change reference** opens the Comparison tab. Search Statistics Canada products
or choose a custom reference. An approximate relationship stays labelled
approximate. Remove a reference to leave the listing without it, or use **Reset
to suggested reference** to restore automatic selection.

If quantity is unclear, enter the amount covered by the stated price. For
`$4.98/lb`, choose a rate of **1 lb**, not a package of 4.98 lb. Package and rate
choices save automatically; invalid input stays visible with an explanation.
Assumptions are labelled estimates. Mass, volume and count are not interchangeable.

**Price vs average** uses the signed percentage, including differences inside the
near-average color band. Equal and non-comparable prices remain under Any.
Private automatic custom references can give different results for another
profile. Changing this selector clears the legacy comparison-status filter.
The average view updates on reference changes, dataset events and new requests;
reload after external source changes made while this view is idle.

## Monthly price trends

Open **Price trends** (`/trends`) to search imported Statistics Canada products
by name or published size. Typing shows product suggestions within the selected
category. Use arrow keys and Enter, or select a suggestion, to open its price
history for the current region and month. Escape closes suggestions; Enter/Search
without a highlighted suggestion filters the catalogue. Choosing a suggestion
opens history without adding the product to your shopping references. Choose a
region, product and year. Missing observations stay gaps. Hover,
tap, use month controls, or focus the chart and use arrow keys. Compatible weight
series support per kg/per lb; fixed packages retain their published basis.

Search, category, product, region, year and result page are bookmarkable.
Whitehorse and Yellowknife are city series. **Reload prices** rereads the
stored data when you want an update. Price trends leaves prices in place
while the page is idle or you return to the tab.
Reload prices does not download a new source release. Use **Flyers & analysis →
Fetch Flyers → Update Statistics Canada data** for that.

![Source-product suggestions in Price trends, alongside the selected monthly history](screenshots/trends-search.png)

### Take reference prices shopping

In **More → Price trends** (`/trends`), choose a **Region** and **Month**, then check the products you want. **Latest available** uses the newest
usable price for each product. Missing prices for a chosen month are marked unavailable.
Region and month stay in the URL, and your product selection stays in your
private profile. Select up to 100 products. Selections remain when you search,
change category or move to another result page. Use a checkbox or the list's
remove button to remove a product.

Open **Review list → Preview list** for a short, selectable list of prices and
units. **Source details** links to the Statistics Canada table and licence.
**Product note** appears when a product has an explanatory note. **Print / PDF**,
**Download text**, **Copy list** and **Email list** include the same prices
and source information. **Email list** opens a draft in your email app, where
you choose the recipient and send it. Copy and text download are also available.
The full list is passed to the email app; browser and mail-app limits can vary.
If a draft does not open, use **Copy list** or **Download text**. This list uses
published monthly averages and does not require flyer offers or create Watchlist
entries.

![Shopping references with monthly prices, source information and sharing controls](screenshots/shopping-references.png)

## Watchlist and shopping lists

Use a bookmark to save an offer into the selected Watchlist group. **Save to…**
chooses a group directly. In Watchlist (`/plan`), type a grocery need or select a
flyer suggestion to save its exact offer. Re-selecting the same offer/group keeps
its quantity and checkmark.

Hover over **Watchlist** in the header, or focus it with the keyboard, for a
preview of up to five items across your groups. The preview shows quantities,
purchased items and saved offer prices. Prices are saved snapshots; open the
full watchlist to check current offers. Press Escape to dismiss the preview.
Clicking or tapping **Watchlist** opens the full list as before.

Create groups, rename or reorder them in **Group settings**, move items, set
quantities and check off purchases. Checkmarks survive refreshes. Removing an
item offers Undo. Deleting a group asks for confirmation and names the remaining
group that will receive its items. Cancel leaves the group unchanged.

The group heading shows shopping progress. All groceries stay visible together,
including checked-off purchases. **Clear all lists** removes groceries from every
group, including checked-off items, after confirmation. Group names are kept for
reuse. Cancel leaves all items unchanged; confirmed clearing cannot be undone.
Add groceries above the item cards, and expand **Group settings** beside the
group controls for less frequent changes.
Quantity, unit and group controls remain visible on each card, including on
phones. The Group selector appears when there is more than one group.
**Browse flyers** returns to your saved browsing filters.

**Check prices** searches loaded flyers; it does not download new ones. A verified
new offer is shown separately from the saved original. Ambiguous alternatives
require **Use this deal**. Expired, upcoming, missing and unverified offers stay
saved and carry availability labels. **Price breakdown** explains package
rounding and estimated cost; conditional or incompatible calculations are flagged.

**Compare other offers** groups exact repeated appearances within the same flyer.
Expand the appearance count to open any original item page. Different prices,
sizes, terms and incomplete evidence remain separate. Your selected offer keeps
its saved item link and is labeled **Current selection**.

Fetch-age labels show the last successful flyer download. Offers fetched at
least 48 hours ago show **older data** but remain available while their dates are
valid. Missing timestamps say **Fetch time unavailable**. **Check prices** reads
stored offers; use **Flyers & analysis** to download fresher data.

Under **Print and share**, print the current group or all groups, save a PDF using
the browser print dialog, copy/download text, or open a draft in your email app.
Completed items are excluded by default. The app does not send email itself.

**Email list** creates a simple summary grouped by store, with blank lines
between items and separate lines for quantity, price and expiry. It omits
reference, confidence and comparison details. Groceries without a store appear
under **Choose a store**. For larger text and bold store headings, names and
prices, use **Copy formatted email** and paste into your email draft. Email links open a
plain-text draft; copying preserves formatting in email apps that support it.
**Preview email** shows the formatted summary. PDF and text downloads retain the
full list organized by your watchlist groups.

## Correct an item

Use **Edit item** beside the product on any item tab.

- **Price & size:** correct the price, name, description or explicit flyer quantity.
  Text/quantity uses **Save product details**; price edits autosave after a pause
  or leaving the field. **Restore source price** removes a price correction.
- **Comparison:** choose a reference, region and relationship. Open
  **Comparison quantity** to adjust the size or unit for that comparison.
- **Category:** choose a correction or **Automatic** to restore the suggestion.

Price corrections accept positive CAD amounts up to $100,000 with at most two
decimal places. Source evidence is retained; corrections do not transfer blindly
to changed listings. Editing requires [local/token access](CONFIGURATION.md#access-controls).
Tokens are not saved in browser storage.

Close with Close or Escape. Arrow keys navigate tabs. **Change history** lists
saved old/new values. Clearing history removes timeline entries without reverting
active corrections. **AI analysis** keeps evidence and suggestions separate.

## Custom references

Use **More → Your data → Custom references** (`/references`) to add, edit, search
or delete estimates. Enter a name, CAD amount, quantity and unit; date, area and
source notes are optional. Each profile can hold up to 100 references. They work
without StatCan data and have no invented monthly history.

Selecting an entry for a listing shares that reference snapshot. The rest of the
library stays private. Editing/deleting an entry updates its linked shared
snapshot when it still agrees with the previous entry. Automatic suggestions use
the current profile's library and remain estimates; ambiguous matches stay empty.

## Saving and privacy

Lists, filters, reference geography and custom libraries save in the server's
personal database, identified by an HttpOnly browser profile cookie. There is no
sign-in or automatic device synchronization. Clearing the cookie loses access,
not the stored records. Export/restore in **Your data** transfers data between
browsers. Keep an export before clearing cookies.

Product corrections, selected listing references and comparison settings are
shared across the app. Earlier profile-specific choices can remain until a
shared choice supersedes them. URLs take precedence over saved browsing filters.
Search and navigation caches stay in session storage/memory.

A spinner beside the logo indicates pending saves; a check briefly confirms
success. Its space stays reserved. Errors and conflicts have recovery controls.
Unsaved edits remain in the current tab for retry/export, but cannot survive a
forced tab close. Wait for saving to finish before closing. Conflicting changes
do not silently overwrite another tab's saved version.

Old localStorage values import once without replacing server records and remain
as an import backup. Exports include personal records, not flyer datasets or raw
AI evidence. Restore replaces matching records and can update shared references
included in those choices. See [backups](RELEASE.md#backups-and-rollback).

## Update data and analyze offers

Settings saves a postal code without downloading. **Flyers & analysis** (`/data`)
owns downloads, optional analysis, source groups and tools. Its four tabs separate
**Fetch Flyers**, **Offer Analysis**, **Stored data**, and **Sources & tools**. Stored data shows
sizes by category, including recovery backups and retained source downloads.

**Fetch Flyers** downloads and saves the offers you select. If monthly averages
are missing, the app loads Statistics Canada data afterward and builds suitable
price comparisons. Flyer offers stay saved if the reference load fails. Use
**Load Statistics Canada data** on this tab to retry, or to load averages before
fetching flyers. Once loaded, the button offers **Update Statistics Canada data**.

**Offer Analysis** optionally checks stored offers across supported categories and all stored locations.
**Start Analysis** creates a fresh current-week run. **Resume Analysis** appears
for unfinished or cancelled current-week work and keeps completed results.
While analysis runs, you can cancel it; wait for confirmation before resuming.
Data updates and analysis cannot be started together.

Membership wording and purchase limits are offer information. Analysis uses
the advertised price without checking membership eligibility. Competing prices,
unclear pricing units and unresolved multibuy quantities receive specific
review notes. Corrections are applied before reference matching and calculation.

Resume keeps completed products and continues unfinished products from their saved
step. An interrupted operation starts again, reusing earlier saved steps. Reference
and save errors remain retryable even if extraction succeeded. A missing suitable
reference can be a completed result.

When a product has an analysis result, **Clarify this product** opens the
reanalysis form from the product summary or AI analysis tab. Weekly results
offer the same action for failed or flagged products. Enter the corrected
product description and choose **Update product**. **Review item** takes you from
**Needs your review** to the flagged details. You can type while the form checks
for saved analysis. If an eligible item’s earlier run is unavailable, saving
starts a fresh analysis for that item. Use **Edit item** to correct saved
fields directly. Explicit product names, quantities and prices in your
clarification override conflicting flyer/OCR values. Write naturally, such as
“These are navel oranges at $0.84 per pound” or “Organic apples in a 500 g bag for
$2.99”. A product-only description such as “Boneless chicken thighs” also works.
The form offers optional price/size guidance after you leave the text box; it does
not require every detail. **Examples & tips** contains more examples and optional
field labels for precise overrides.

To change the price reference too, write “Compare with pork shoulder cuts” or add
`Reference: Mini cucumbers`. The app tries Statistics Canada first, then your saved
custom references. It shares only the selected custom estimate. If neither has a
match, the form shows **Reference needs review** with a **Review reference** link;
select or create the reference in the item editor. A reference name containing a
size does not change the flyer’s size. Later reference edits are kept.

The latest saved clarification follows the same source offer across analysis runs. The panel shows saved or
confirmed fields and any remaining review notes. An explicit correction replaces
an older manual value for that field. If you edit the field after submitting a
clarification, analysis keeps the newer edit and offers a further save.
The primary button becomes **Retry update** when a saved description needs another
attempt, or **Retry analysis** when an unfinished step has no description.
When the original run can be resumed, only that product is retried. User clarification is shared
for that offer and labelled separately from original OCR; uncertain evidence and
unsuitable references can still need review. A browser, runtime or storage problem
requires repairing that problem before retrying. If saving succeeds but queuing
fails, the saved clarification remains available for the next attempt.

Update progress separates fetched flyers, saved offers, removed listings and
download errors. Saved counts include updated listings as well as new ones.
The outcome distinguishes saved flyers from price-comparison failures. Expand
**View update activity** for timestamped details.

[Operations](OPERATIONS.md)
explains deletion and backups. [Analysis](ANALYSIS.md) covers optional tools,
supported categories and evidence limits. Visiting Browse does not download flyers.
