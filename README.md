# Kind Pharmacy Suite

A local-first pharmacy management suite: billing/POS, demand creation, expiry
tracking, reporting and — new — **Expired Medicines & Returns**. Everything runs
as static files in the browser; data lives in `localStorage`, optionally mirrors
to a Google Sheet through the included Apps Script backend, and can be backed up
to a JSON file or exported to Excel/CSV/JPEG/PDF.

## A quick look

| Expired stock | Forecast & returns |
|---|---|
| ![Expired stock list](docs/screenshots/expired-stock.png) | ![Forecast and return plan](docs/screenshots/forecast.png) |

| Company-wise return plan | Import with validation |
|---|---|
| ![Companies](docs/screenshots/companies.png) | ![Import preview](docs/screenshots/import.png) |

| Record a return | Phone layout |
|---|---|
| ![Return dialog](docs/screenshots/return.png) | ![Mobile cards](docs/screenshots/mobile.png) |

## Running it

Open `index.html` directly, or serve the folder (recommended for service-worker
offline support, which browsers disable on `file://`):
```powershell
# any static server works
python -m http.server 8080
# then open http://localhost:8080/
```

Install it from the browser menu ("Install app" / "Add to Home Screen") to use it
as a PWA. All libraries are vendored in `assets/vendor/`, so the suite works
offline; only live cloud sync needs a connection.

### Cloud sync (optional)

1. Open the Google Sheet, **Extensions → Apps Script**, paste `Code_1.gs`.
2. **Deploy → New deployment → Web app**, execute as *Me*, access *Anyone*.
3. Copy the `/exec` URL into `KP_CLOUD_URL` (`window.KP_CLOUD_URL` in
   `Expired_Medicines.html`, `const KP_CLOUD_URL` in the other pages).

Missing or offline backend is not fatal: every page keeps working from local data
and retries in the background.

## Expired Medicines & Returns (`Expired_Medicines.html`)

### Where the data comes from

The page does not keep its own inventory copy. It reads the two existing trackers
and de-duplicates them:

| Tracker | `localStorage` key | Notes |
|---|---|---|
| New Stock Expiry Check | `newStockTrackerData` | has supplier + Excel import |
| Expiry Tracker | `medicineTrackerData` | legacy list |

A batch is identified by **medicine + batch number + expiry**. When the same
batch exists in both trackers, the richer row wins (supplier, brand) and the
larger quantity is shown, flagged as “qty differs across trackers”. The source
selector lets you look at one tracker or the merged view.

### Views

* **Expired stock** — search, status/company/supplier/month/date/batch filters,
  sortable columns, pagination, multi-select, row details.
* **Forecast & returns** — configurable 1/3/6-month (or custom) warning window,
  horizon, month/date range, buckets for *Expired*, *Expiring soon* and
  *Upcoming*, a monthly exposure chart, a company return plan and per-batch
  return values.
* **Companies** — company-wise totals, stock value, expired/expiring value,
  returnable value, policy window, plus company return-list printing.
* **Returns register** — every return and write-off with date, company, batch,
  quantity, value, status (`pending → sent → accepted → credited / rejected`),
  reference and notes.

### Return policy engine

Policies resolve **company → supplier → default** (first match wins, fields merge).
Each policy controls:

| Field | Meaning |
|---|---|
| Window before expiry | How many days before expiry the batch becomes returnable |
| Accepts expired | Whether the company takes back already-expired stock |
| Expired grace | Days after expiry that returns are still accepted |
| Max returnable % | Cap on the portion of the batch that can be returned |
| Credit % of cost | Percentage of purchase cost credited |
| Restocking fee % | Deducted from the credit |
| Minimum quantity | Smallest return the company accepts |

Eligible quantity = stock on hand capped by *max %*; estimated credit =
`qty × purchase price × credit % − restocking fee`. Batches outside the window,
below the minimum, already expired without an accepting policy, or out of stock
are clearly explained instead of silently showing zero.

### Import

Excel (`.xlsx`/`.xls`), CSV and JSON are accepted. Column names are detected
automatically (e.g. “Item Name”, “Medicine”, “Product”; “Company”, “Manufacturer”;
“Supplier”, “Distributor”; “Batch”, “Lot”; “Qty”, “Stock”; “Rate”, “Purchase
price”; “Expiry”, “Exp date”), including Excel serial dates, `DD/MM/YYYY`,
`YYYY-MM-DD`, `MMM YYYY` and month-only values (treated as valid to month end).

Before anything is written you get a preview with:

* valid / invalid / duplicate / new counts, and row-numbered error messages;
* a downloadable CSV error report;
* an import mode: **add new only** (default, duplicates are skipped) or
  **update matching** (quantities and prices replaced);
* a warning when a batch number already exists with a different expiry.

Imports are **idempotent**: importing the same file twice never doubles stock.
Repeated lines inside one file are merged with a weighted average cost, and a
matching batch in the other tracker is kept in sync.

### Export & print

* **Excel** — real `.xlsx` with title, metadata, auto-filter, column widths and a
  totals row; optionally one sheet per company plus a summary sheet.
* **CSV** — clean header row, UTF-8 BOM for Excel compatibility.
* **JPEG** — paginated A4-landscape report image; longer lists are delivered as a
  zip of numbered pages.
* **Print** — company-grouped report with subtotals, or a register print.

### Data safety

* Duplicate detection uses medicine + batch + expiry; no blind appends.
* Returns and write-offs ask for confirmation and never write negative stock.
* Stock movements are applied to **every copy** of that batch (both trackers)
  and appended to the matching stock ledger (`newStockLedger`,
  `medicineStockLedger`) with direction, quantity, reason, note and balance.
* Destructive actions (delete a register row, write off stock, reset settings)
  require confirmation.
* A JSON backup of settings, policies, returns and both trackers is available in
  **Settings → Download backup**.

## Project layout

```
index.html                        Dashboard
POS.html                          Billing / POS
Expiry_Check.html                 Expiry tracker
New_Stock_Expiry_Check.html       New stock intake + ledger
Expired_Medicines.html            Expired stock, forecast, company returns, register
Reports.html                      Sales / inventory / expiry reports
Code_1.gs                         Google Apps Script backend
assets/
  kind.css                        Design system for the new workspace
  kp-core.js                      Pure domain logic (dates, policies, import, reports)
  kp-store.js                     Storage, stock movements, returns, cloud sync
  kp-ui.js                        Icons, dialogs, toasts, XLSX/CSV/JPEG/print
  expired-app.js                  Expired & Returns page controller
  vendor/                         SheetJS, Chart.js, jsPDF, html2canvas, Font Awesome
tools/                            Test harness and maintenance scripts
```

## Tests

```powershell
# 16 unit tests: date parsing, classification, policy maths, import, CSV
node --test --test-isolation=none tools/test-core.mjs

# 68 end-to-end checks in headless Chrome against deterministic fixtures
node tools/test-ui.mjs

# Layout audit: six pages × four widths, horizontal overflow + console errors
node tools/audit.mjs

# Offline check: every page with all http(s) requests blocked
node tools/test-offline.mjs
```

The browser tests need a headless Chrome listening on port 9333:

```powershell
& 'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe' `
  --headless=new --remote-debugging-port=9333 `
  --user-data-dir="$PWD\.tmp\chrome-live" --remote-allow-origins=* `
  --allow-file-access-from-files --no-first-run
```

`tools/test-ui.mjs` seeds fixtures and blocks the Google backend, so it never
touches live data.

## Known behaviour worth remembering

* Expiry dates are inclusive: a batch expiring today is *not* expired yet
  (`Expires today`), and becomes expired the next day.
* Month-only expiry values are treated as the last day of the month.
* The dashboard and the Expired workspace merge both trackers; the older pages
  still read their own keys, which is why stock movements update both.
* Service-worker caching only works over http(s), not `file://`.
