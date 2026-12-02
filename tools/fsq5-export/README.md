# FSQ5 Excel exporter

Fills the official Freshcare FSQ5 record templates (.xlsx) with the records from the
Kinagin Farm Forms Google Sheet, ready to print or show at the audit.

- Uses the **official template** for every form, so the Freshcare logo, colours, borders,
  drop-down lists, print areas and headers/footers stay as Freshcare made them. Only cell
  values are written (directly in the .xlsx XML; the file is not re-saved by a spreadsheet
  library, which would drop the logo).
- When a form's table is full, an **overflow page** is added: an exact copy of the form
  sheet named `<sheet> (2)`, `(3)` … placed after it, with the business name repeated.
  Table pages are set to print on one page each.
- **Read-only:** it never writes to the Sheet. It never reads the **Users** or
  **Employees** tabs (PINs and staff details stay out of the exports).
- **Never invents values.** Blank in the Sheet = blank on the form. Signature and
  sign-off boxes are only filled from a sign-off recorded on the phone (name + time);
  other signature boxes (e.g. on the CAR and slashing forms) are left blank to sign by hand.
  The only calculated values are the spray earliest harvest date (application date + the
  longest withholding period recorded) and the fertiliser earliest harvest date
  (application date + the exclusion period chosen on the phone).

## Install

Python 3.9 or newer.

    pip install -r requirements.txt

## Templates

The Freshcare templates are Freshcare material and are **not kept in this repository**.
Put the downloaded FSQ5 forms in one folder (file names as Freshcare supplies them, e.g.
`Form_S11 Crop Protection Products Application Record_V4.xlsx`; the highest `_V` number
is used), plus the two Kinagin forms `Kinagin - Slashing Record.xlsx` and
`Kinagin - Visitor Sign-in Register.xlsx`. A form whose template is missing is skipped
with a message.

## Run

From a downloaded copy of the Sheet (Google Sheets → File → Download → Microsoft Excel):

    python3 fsq5_export.py --templates "path/to/FSQ5 forms" \
        --sheet-xlsx "Kinagin Farm Records.xlsx" --out exports \
        --from 2026-07-01 --to 2026-12-31

Straight from the web app (read-only GET; needs the farm sync key, which is read from
the environment so it never lands in a file or shell history file you share):

    export KINAGIN_TOKEN='the farm sync key'
    python3 fsq5_export.py --templates "path/to/FSQ5 forms" \
        --url "https://script.google.com/macros/s/…/exec" --out exports

Options:

| Option | Meaning |
| --- | --- |
| `--from`, `--to` | Only records dated in this range (YYYY-MM-DD). Default: everything. |
| `--business` | Text for the “Business name” box. Default `Seth Investment Pty Ltd – Kinagin Farm`. |
| `--exclude-record-id ID` | Leave out one record (e.g. a test entry). Repeat for more. |
| `--include-empty` | Also write a blank copy of forms that have no records. |

Output file names: `S11 Crop Protection Products Application Record - Kinagin - <period>.xlsx`
for the table forms; one file per record for `M4 Corrective Action Record - <Record ID>.xlsx`,
`M4 Complaint Record - <complaint no>.xlsx`, `S12 … Treatment Record - batch <ID>.xlsx` and
`P26 Process Monitoring Record - <date> <line>.xlsx`.

## What goes where

| Sheet tab (app form) | FSQ5 form | Notes |
| --- | --- | --- |
| Spray Records | S11 Crop Protection Products Application Record | EHD = date + longest WHP; signature = applicator sign-off |
| Chemical Stock | S11 Crop Protection Products Inventory Record | received and disposed movements only (stocktakes and usage are not on this form) |
| Chemical Authorisation | S11 Chemical Authorisation Record | latest entry per person |
| Fertigation | S12 Fertilisers and Soil Additives Application Record | EHD from exclusion period |
| Compost Treatment | S12 Fertilisers and Soil Additives Treatment Record | one file per batch: start, readings, verification |
| Harvesting | P26 Harvest, Packing and Dispatch Record | |
| Process Monitoring | P26 Process Monitoring Record | one file per date + line |
| Packing Record | P27 Packing Record | |
| Calibration | S15 Calibration Record | |
| Training | M3 Training Record | |
| Corrective Actions | M4 Corrective Action Record (CAR) | one file per CAR; signatures left blank |
| Complaints | M4 Complaint Register – Complaint Record | updates with the same complaint number are merged |
| Bait Stations | S19 Pest Bait Station Monitoring Record | |
| Pest Sightings | S19 Pest Sighting Record | |
| Maintenance (Slashing / mowing) | Kinagin – Slashing Record | |
| Visitor Sign-in | Kinagin – Visitor Sign-in Register | |

Not exported: P24 postharvest chemicals, S13 water treatment and S12 livestock (N/A on
this farm); M6 incoming goods (the app has no equivalent record); P27 traceability tests
(done by hand); insect, irrigation and fuel logs (no FSQ5 form).

## Changing a form

The mapping is in `forms.py`:

- **Table forms** (`TABLE_FORMS`): `template` (file name pattern), `sheet`, the first and
  last body rows, and `cols(row, ctx)` which returns `{column letter: value}` for one record.
  If Freshcare issues a new template version with moved rows, change `first`/`last`.
- **One-record forms** (`CAR_FORM`, `COMPLAINT_FORM`, `PROCESS_FORM`, `COMPOST_FORM`):
  a function returns `{cell: value}` for the record.
- Sheet headings are read by name (`g(row, 'Heading', 'fieldId')`), so adding columns to
  the Sheet does not break the exporter.
- Writing into a merged area must use its top-left cell; `xlsxfill` refuses anything else
  so mistakes show up straight away.

## Tests

    python3 -m unittest discover -s tests

These use a small stand-in template, so they run without the Freshcare files.
