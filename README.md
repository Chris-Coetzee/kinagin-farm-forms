# Kinagin Farm Forms – Mobile App

A mobile-first Progressive Web App (PWA) for Kinagin Farm employees to record field data on their phones. Records are kept on the phone and sent to a shared Google Sheet.

## Forms included
Field records:
- Spray Records (FSQ5 11.13 spray record, with earliest harvest date)
- Insect Reports (trap counts, photo, exotic pest hotline prompt)
- Irrigation Records
- Fertiliser Applications (fertigation, spreading, foliar, compost – saved to the Fertigation tab)
- Harvesting Records (lot ID, crew, bin checks and withholding period check)
- Diesel & Petrol

Freshcare registers and logs:
- Chemical Stock (received, used, disposed, stocktake)
- Calibration
- Maintenance & Cleaning
- Corrective Actions & Complaints
- Training Register
- Visitor Sign-in

## Cloud Sync (Google Sheets)
1. Create a Google Sheet and open Extensions → Apps Script.
2. Paste the code from `GoogleAppsScript.js`.
3. Deploy as Web App (Execute as: Me, Who has access: Anyone).
4. Open `config.json` and paste the Web App URL into `SYNC_URL`. Phones and the report page load this farm default automatically the next time they are opened with signal. Workers do not need to paste the address into **Cloud Sync Settings**.
5. New records appear in the Sheet and stay saved on the phone until they are confirmed.

When you change the Apps Script, use **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy** so the Web App URL stays the same. If you do create a new deployment, paste the new URL into `config.json` once — every phone will pick it up; workers do not have to update it themselves.

A different address can still be saved under **Cloud Sync Settings** on one phone (or on the report page). Tap **Use farm default** to go back to the address in `config.json`.

Optional sync key: in the Apps Script editor open Project Settings → Script Properties, add `KINAGIN_TOKEN` with a secret value, then enter the same value as the **Sync key** on each phone (and on the computer used for `report.html`). Without the property, any phone with the URL can send records. This repository is public, so leave `SYNC_KEY` in `config.json` empty unless you accept that the key would be visible to anyone.

## How to use on a phone
1. Open the GitHub Pages link.
2. Tap the browser menu → “Add to Home Screen” / “Install App”.
3. Use it like a normal app. It works offline after the first load; records wait on the phone and are sent when there is signal.

## Changelog

### December 2026 – Freshcare FSQ5 update (form version `FSQ5-2026.12`)
Every record
- Required **Record completed by** on every form (FSQ5 2.02). It fills in from the operator name and remembers the last name used.
- Each record gets a record ID (`KF-SPRAY-…`), business name, form version and the phone's local save time.
- Default dates now use the phone's local date. Before, records saved before 10 am Queensland time defaulted to yesterday's date.
- Staff names come from one list in the code (`PEOPLE`) instead of seven copies.

Records security (FSQ5 2.04)
- Records are queued on the phone and retried when the phone comes back online, when the app is reopened, and every 2 minutes while anything is waiting. Each record shows whether it is confirmed in the Google Sheet.
- **Sync now** and **Export all records** buttons on the Saved Records screen. The home screen warns when records are not confirmed.
- **Clear All Data** refuses while unconfirmed records exist that have not been exported, then needs the word DELETE typed.
- If the phone runs out of space, photos of records already in the sheet are removed first; a record is never dropped silently.

Spray (FSQ5 11.09, 11.10, 11.13)
- Start and finish time, total volume applied, tanks and area.
- Spray type: Insecticide, Fungicide, Herbicide or Other, with a disease list for fungicides and a free-text target.
- For each product: APVMA number (optional), batch, rate with a fixed unit list, and WHP in days – all required except APVMA.
- Earliest harvest date (spray date + longest WHP) is shown on the form and saved.
- Wind speed and direction are required and now fill the sheet's **Wind** column (it was always empty). Wind over 20 km/h asks for confirmation.
- Optional reason and temperature, drift incident with details, and Knapsack / spot sprayer and Other in the sprayer list.

Harvest (FSQ5 15.03, 27.01)
- Lot / batch ID made from block and date (`KIN-MAC3-20261202-01`), editable.
- Picker / crew (required), estimated weight, customer / processor, delivery docket number.
- Bin hygiene check (required) and block foreign-object check.
- Withholding period check against spray records on this phone and the spray tab of the sheet. Harvesting inside a WHP is blocked unless a supervisor ticks an override and gives a reason; the result is saved in **WHP Check**.

Diesel & Petrol
- **Filled from**: Farm bowser, Jerry can / drum or Service station. Meter readings are only asked for from the bowser.
- Closing must be at least opening; an unmoved meter is rejected; litres that do not match closing minus opening need confirming.
- Litres over 1,500 L are blocked (this stops entries like 823,004 L).
- A gap between this opening reading and the last closing reading on the phone needs confirming and is saved as **Meter Gap (L)**.
- Separate odometer (km) and engine hours fields; the old Hours/Odo column still gets both.

Other forms
- Irrigation: water source (required) and volume.
- Fertiliser: method list, batch, rate with unit, total quantity, equipment, and wind for broadcast or foliar applications (FSQ5 12.11).
- Insect: “possibly exotic pest” tick box with the Exotic Plant Pest Hotline 1800 084 881 (FSQ5 21.04).
- New forms: Chemical Stock, Calibration, Maintenance & Cleaning, Corrective Actions & Complaints (a CAR can only be closed when the fix is verified effective), Training Register, Visitor Sign-in.

Apps Script (version 2)
- New columns are added at the **end** of existing tabs, so older rows keep their columns. New tabs are created for the new forms.
- Duplicate protection: a record sent twice is only written once (checked against FullRecords).
- A lock stops two phones writing at the same moment, and text starting with `=` is stored as text, not a formula.
- `?ping=1` reports the script version, so phones only re-send older records once version 2 is running.

Report page
- New report types, correct HTML escaping, local dates, and the sync key when one is set.

## After merging this update
1. Merge the pull request. GitHub Pages republishes the app within a few minutes.
2. Open the Google Sheet → Extensions → Apps Script. Replace all of the code with the new `GoogleAppsScript.js`, then save.
3. **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy.** Do not create a new deployment, or the URL would change. If the URL does change, paste the new one into `config.json` once; phones update themselves.
4. Paste the current Web App URL into `SYNC_URL` in `config.json` if it is not already there. Optional: add the `KINAGIN_TOKEN` script property and enter the same sync key on each phone (do not put the key in `config.json` unless you accept it being public).
5. On each phone, open the app with signal, close it fully and open it again so the new version (cache `kinagin-v8`) loads. Check the new forms appear.
6. On each phone, open **View Saved Records** and tap **Sync now**. Older records show “Older record – not confirmed” until the version 2 script confirms them; duplicates are skipped by the sheet.
7. Only use **Clear All Data** after every record shows “In Google Sheet”, or after exporting.
