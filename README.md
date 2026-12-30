# Kinagin Farm Forms – Mobile App

A mobile-first Progressive Web App (PWA) for Kinagin Farm employees to record field data on their phones. Records are kept on the phone and sent to a shared Google Sheet.

## Forms included
Field records:
- Spray Records (FSQ5 11.13 spray record, with earliest harvest date)
- Insect Reports (trap counts, photo, exotic pest hotline prompt)
- Irrigation Records
- Fertiliser Applications (fertigation, spreading, foliar, compost – saved to the Fertigation tab)
- Harvesting Records (lot ID, crew, bin checks, withholding period check, earliest harvest date, packing date and release for sale)
- Compost Treatment (S12 treatment record: batch start, monitoring readings, verification)
- Diesel & Petrol (vehicle list from the asset register; km or hours required; service due warnings)
- Machinery Service (open to everyone, Done by required; updates the Service Schedule)

Packing shed:
- Packing Record (P27: packaging, batch ID, customer and dispatch)
- Process Monitoring (P26 process monitoring record)

Freshcare registers and logs (🔒 = needs an admin's name + PIN, see “PIN access” below):
- 🔒 Chemical Stock (received, used, disposed, stocktake; permit number and expiry, container size)
- 🔒 Chemical Authorisation (S11: who may store, handle, apply and dispose of chemicals)
- 🔒 Calibration (equipment ID and location)
- Maintenance & Cleaning (including slashing / mowing by block) – open to everyone, no PIN (so workers can record slashing themselves)
- 🔒 Corrective Actions
- 🔒 Complaints (M4 complaint record; updates use the same complaint number)
- 🔒 Training Register (a whole session at once: tick the people, tick the topics, everyone signs)
- Bait Station Check and Pest Sighting (S19, open to everyone)
- Visitor Sign-in (open to everyone)

Postharvest chemicals (P24), water treatment (S13) and livestock records are not used on this farm (N/A), so they have no form.

**Sign-offs.** Spray (applicator), Fertiliser (operator) and Harvesting (recorder) end with a sign-off box. The person ticks “I confirm…”, and the record stores their name and the time on the phone, for example `Wayne – confirmed on phone 2026-12-02 07:15`. There is no drawn signature. Chemical Authorisation records the authorising admin the same way (`… – authorised on phone …`).

## Employee names
The name dropdowns on every form (Applicator, Operator, Recorded by, Calibrated by, Done by, Responsible person, Verified by, Host, Record completed by, and the Picker / crew and Trainee suggestions) come from an **Employees** tab in the Sheet. There is one shared list for all of those fields.

The Apps Script creates the tab if it is missing (or run `ensureEmployeesSheet` from the editor) and fills it once with the current names. Columns are `Name` and `Active`:
- Edit a name in place (for example changing “John S” to the full surname). Phones pick up the new list the next time the app is opened with signal (also when it comes online or you return to it).
- `Active`: leave blank or `yes` for a current person; `no` hides them from the dropdowns. Names already saved on existing records are not changed.
- Until a phone has fetched the tab, it uses the built-in list so the forms still work offline. After that, the cached list is used offline too.
- The employee list needs the sync key, the same as the Users tab.

The PIN name picker still comes from the **Users** tab, not this list.

## Spray products: pick a product and the details fill in
The **Chemicals** tab lists the products on the Spray form's dropdown. The Apps Script creates it (and fills it with the farm's chemical table) the first time version 7 runs, or run **Kinagin → Set up Chemicals tab**. One heading row, then one row per product; columns are found by heading.

| Column | Meaning |
|---|---|
| Product | Name shown in the dropdown and saved on the record |
| Active Ingredient, Group | Saved on the record (Spray Records columns **Active Ingredients** and **Chemical Groups**) |
| Spray Type | Insecticide, Fungicide or Herbicide. Sets the form's Spray type when it is still blank and groups the dropdown |
| Main Targets | Comma-separated. All of them are filled in and saved |
| Rate Min, Rate Max, Rate Unit, Rate Note | Shown as `105–130 g/100 L`. Leave Rate Min blank for "check the label": the worker then types the rate. Unit must be one of mL/100 L, L/100 L, g/100 L, kg/100 L, mL/ha, L/ha, g/ha, kg/ha |
| WHP Days (all crops) | Withholding period in days (0 = nil) |
| WHP Avocado (days), WHP Macadamia (days) | Used instead of the all-crops value for that crop. The crop comes from the blocks ticked |
| WHP Note | Shown to the worker, e.g. "Nil (usually)" |
| Active | Blank or yes = shown; `no` hides the product |

A blank WHP (and no crop value) means "check the label": the worker types it in. Picking **Custom** on the form opens every field for typing. Until a phone has downloaded the tab it uses the built-in list in `index.html` (`FALLBACK_CHEMICALS`, kept identical to `SEED_CHEMICALS` by `tests/chemicals.test.js`). The list needs the sync key, like Employees and Assets.

## Servicing: assets, service schedule and due warnings
Four tabs in the Sheet drive this (Assets, Service Schedule, Service Settings and, from script version 8, Current Readings). The Apps Script creates any that are missing (or run **Kinagin → Set up servicing tabs**, which appears in the Sheet menu after a reload, or `setupServicingTabs` from the editor).

**Assets** – the master list, taken from the asset register (`Seth_Asset_Register`). One heading row, then one row per asset. Columns are found by their heading, so the order can change and extra columns are ignored. That keeps it simple for a daily job that overwrites the whole tab.

| Column | Meaning |
|---|---|
| Asset ID | The register's **No** (v3, T5, EX1, I39 …). Stored with every fuel and service record. |
| Name, Type, Group | Name shown on the phone; Group = heading in the dropdown (Utes & cars, Tractors, Heavy machinery, Irrigation pumps …) |
| Make, Model / Description, Year, Rego, Serial / VIN, Fuel Type, Location, Register Sheet, Notes | Copied from the register for reference |
| Register Status | Active, Under Repair, Scrap Yard, Stolen, Not Active (blank = active, e.g. irrigation pumps) |
| Selectable | Y/N. **Blank = worked out from Register Status: Active and Under Repair can be picked; Scrap Yard, Stolen and Not Active are hidden.** |
| Uses Fuel | Y = shown on the Diesel & Petrol list |
| Meter | `km`, `hours` or `none`. km/hours becomes **required** on the fuel and service forms. |
| Track Service | Y = should have rows in the Service Schedule (a refuel adds a "General service" row if it has none) |

**Service Schedule** – one row per asset and service type (e.g. "General service", "Engine oil & filter", "500 h service").
- `Interval Days`, `Interval km`, `Interval Hours`: fill in any combination. **Whichever comes first** sets the status. Blank intervals = "No interval" (not tracked yet).
- `Last Service Date / km / Hours`: set by hand, and reset automatically by a Machinery Service record for that row (an older service never replaces a newer one).
- `Current km / Current Hours`, `Reading Date`, `Reading Source`: **filled in from the Current Readings tab** (below). Type readings there, not here. A km or hours typed here is moved to Current Readings.
- `Next Due Date / km / Hours`, `Days / km / Hours Left`, `Status` (OK, Due soon, Overdue, Needs reading, No interval) and `Due Reason` are **worked out by the script** – after each fuel or service record, whenever the tab is edited by hand, and from **Kinagin → Recalculate service schedule**. Don't type in those columns.
- `Notes`: free text (the import puts conflicts from the old maintenance record here).

**Current Readings** (script version 8) – one row per asset in the Assets tab (all of them, including Scrap Yard / Stolen), so there is one place to type a km or hours reading.

| Columns | Who fills them in |
|---|---|
| Asset ID, Name, Type, Rego, Register Status, Reads In | Copied from the Assets tab by the script. New assets get a row (on every fuel/service record, when the Sheet is opened, when Assets is edited by hand, and from the Kinagin menu). |
| **Enter km, Enter Hours, Date of Reading, Source / Note, Ignore Form Readings Up To** (yellow) | **You.** Type the km or hours; the date fills in with today (change it if the reading is older). *Ignore Form Readings Up To* is an optional date: fuel/service form readings on or before it are ignored (test entries, or a replaced meter). |
| Form km, Form km Date, Form Hours, Form Hours Date, Form Entered By, Form Check | The script, from every Diesel & Petrol (and Machinery Service) record. A reading **lower** than the current one never replaces it: it is ignored and listed in *Form Check*. |
| Current km, Current Hours, Current Reading Date, Current Source, Reading Check (green) | Worked out: the **newest** of typed and form readings (the higher one if they are the same day, or if the form reading is newer but lower than what you typed). *Reading Check* warns when a typed reading disagrees with a form reading. |

The Service Schedule, the phones (the "Last known" line and the lower-reading question on the fuel form) and the Services due report all use *Current km / Current Hours*. If a meter is replaced, type the new reading with a later date: your newer reading wins, and later refuels carry on from it. **Kinagin → Rebuild readings from fuel records** re-reads every fuel/service record (oldest first) and rebuilds the Form columns; typed columns are never touched, and fuel rows with "test" in the Notes are skipped. `?action=assets` also returns `readings`, and `?ping=1` shows `readings:true`.

**"Other" fuel records and notes (Dec 2026).** Some older Diesel & Petrol records were saved as vehicle *Other* with the machine in Notes. A note **"Buggy N"** (or "Bungy N") means **Kubota ATV No N = asset A*N*** (owner: Buggy 2 = A2, Buggy 3 = A3). The fuel handler and **Rebuild readings from fuel records** apply this (`NOTES_ASSET_ALIASES`), so a rebuild keeps it. A note **"Irrigation"** is left unassigned: it can be any of the dam pumps or the JCB river pump. A bare number in the old *Hours/Odo* column goes to km or hours by the asset's meter.

**Pumps not in the register.** The diesel pumps at Dam 1, Dam 3 and Dam 6 and the JCB river pump are not in the asset register. They are built into the app and script as fuel-form choices under **Irrigation pumps**, with IDs `DAM1`, `DAM3`, `DAM6`, `RVP1` (hours), and have Current Readings rows. If they are added to the Assets tab later with the same IDs, the built-in copies step aside.

**Service Settings** – the "Due soon" window: 14 days, 250 km, 25 hours by default. Change the numbers in the `Value` column.

**On the phone**
- The app downloads Assets + Service Schedule + Current Readings with `GET <web app url>?action=assets&token=…` (same sync key as the employee list) and keeps them for offline use. Until the first download it uses a small built-in list (the vehicles from the old fuel list, with their asset IDs and meters).
- **Diesel & Petrol:** the vehicle list is built from Assets (Selectable + Uses Fuel), grouped by Group, plus Chipper Yellow, Chipper Grinder, Whipper Snippers/ Chainsaws and Other. The two MF5711SL tractors (T8/T9) are told apart by rego. Picking an asset makes its km or hours required and shows the last known reading. On save, a reading lower than the last known one asks "Save anyway?", and any service due or overdue for that machine is shown in a warning box, e.g. "2018 TOYOTA HILUX (v3): Engine oil & filter due in 120 km". The record stores the asset ID, the display name, the warning text and whether the reading was lower (new columns at the end of the Diesel & Petrol tab). Records from older phones that only have a vehicle name are matched to an asset where the name is clear.
- **Machinery Service:** pick the machine, the service type (its schedule rows, or Other), date, km/hours (required by meter), work done, parts, done by (required), cost, notes and an optional photo. Saved to the **Service Records** tab; it resets the Last Service of that schedule row (a new service type adds a row). Open to everyone, no PIN, like Maintenance & Cleaning.
- **Report page → Services due:** a printable list of everything Overdue or Due soon (also `report.html?view=services`). Opened offline it uses the copy saved in that browser.
- No emails are sent.

## Training Register: one session, many people, every person signs (version 14)
Manager / Locked forms → **Training Register** (admins only, like the other Freshcare registers). The old form took one trainee at a time with a tick-box sign-off.
1. **Session**: date, trainer or provider (pick from the employee list or type a name), optional expiry date, "Competency checked on the job".
2. **Topics** (tick as many as the session covered, plus an "Other topic" box). Every topic shows where it comes from:
   - *Freshcare Food Safety & Quality Standard Edition 4.2*: basic food safety induction before starting work (M3.2); food safety instructions for health status / illness reporting, personal hygiene and hand washing, clothing / personal items / protective clothing / general behaviour (F10.1, F10.2); farm chemical users course AHCCHM307 and AHCCHM304 or equivalent (F4.3, Appendix A-F4); chemical storage, handling, application and disposal for authorised workers (F4.3); allergen identification and control, where allergens are identified (F7.1); Freshcare FSQ 4.2 training for the management representative (M3.1).
   - *ICA-30 Hard Condition of Avocados (Part A)*: harvest (hard condition avocados) and inspection at harvest (the "Harvest" and "Inspection" ticks on the ICA-30 Training Register, 7.2.1 / Attachment 2); secure storage within 24 hours of harvest and staff duties and responsibilities (section 5 duties).
   - *Other farm training* (not required by either standard): Biosecurity, Harvest and bin hygiene, Spray application and calibration, Machinery operation.
3. **Who attended**: tick names from the Employees list (search box, "Tick all shown", "Clear ticks"), or tap **Add name (not on the list)** for a contractor or visitor. Each person gets a card with their own signature pad and an optional certificate number. Unsigned cards have an orange edge, and the summary line turns orange until everyone has signed. The session cannot be saved until every person has signed.
4. **Sheet**: one row per person on the **Training Register** tab, all with the same *Session ID*, the topics (joined with ;), *Topic Source* (Freshcare / ICA-30 / Farm), *Other Topic*, trainer, expiry, the person's certificate number, *Trainee Sign-off* (name + phone time, as before), *Trainee Signature* (the drawn signature), *Attendee No* and *Attendees In Session*. **Training Check** is orange unless it says OK: no signature, a chemical users course with no certificate number, or an expiry date before the training date. New columns are added at the end of the existing tab, so older rows are untouched.
5. The **ICA-30 Picker Training Register** uses the same tick list for people and shows the ICA-30 topics only. It saves them as *Topics Covered* / *Other Topic*. A session ticked with ICA-30 topics on the general Training Register stays on the Training Register tab; the ICA-30 register tab is only filled from the ICA-30 form.
- Script version 14: after pasting the new script, redeploy as a new version. Nothing else to run, the tab and its new columns are made on the first session saved. Older phone apps keep working (one trainee per record).
- Tests: `node tests/training.test.js` (script) and `node tests/training-form.test.js` (phone form, Playwright; screenshots in `/workspace/training-preview`).

## PIN access (Chemical Stock, Chemical Authorisation, Calibration, Corrective Actions, Complaints, Training)
Field forms (Spray, Insect, Irrigation, Fertiliser, Harvesting, Diesel & Petrol) and Visitor Sign-in stay open to everyone. The registers marked 🔒 above show a 🔒 and need an authorised person's name and PIN to open and to submit.

**Users tab.** The Apps Script creates a **Users** tab in the Sheet (if it is missing) with the columns `Name`, `PIN`, `Role`, `Active`.
- `PIN`: 4 to 8 digits. The PIN column is plain text so a leading zero is kept.
- `Role`: `admin` or `worker`. **Only admins can open the locked forms.** Workers can be listed (for later use) but are refused.
- `Active`: leave blank or `yes` for a current user; `no` switches a person off. Changes reach phones the next time they have signal with the app open (the phone checks when the app opens, when it comes online and when you return to it).
- Until at least one user is added, a locked form shows “No PIN users set up yet – add them in the Users tab of the Sheet”. Add yourself first as an `admin`.

**How it works**
- PINs stay in the Sheet. Phones download `{name, role, hash}` only (`GET <web app url>?action=users`), where `hash` is a salted SHA-256 of the name + PIN. The salt is created once and kept in the script property `KINAGIN_PIN_SALT`. The list is kept on the phone, so **unlocking works fully offline**. A 4-digit PIN can still be guessed by someone who has the hash list, so treat this as a sign-off control, not bank security. The user list needs the sync key too.
- Opening a locked form shows a name picker and a PIN pad. The form stays unlocked while it is open, and locks when you leave it or after 15 minutes without use. After 5 wrong PINs there is a 30 second wait.
- Each locked-form record stores who unlocked it (`authName`) and fills / locks **Record completed by** with that name. The Sheet gets an **Authorised By** column at the end of the locked tabs.
- **The Sheet checks too.** Every locked-form record carries the name and the PIN hash (queued offline records too). The Apps Script rejects it unless it matches an *active admin* in the Users tab. Rejected records are **not lost**: they stay on the phone, show a red “REJECTED by Google Sheet” badge with the reason in View Saved Records, and the home banner counts them. They are not retried automatically; fix the Users tab and tap **Sync now** (the other records keep syncing as normal). Records that already reached the Sheet are never checked again, so duplicates are still skipped.
- To change which forms are locked, edit `LOCKED_FORMS` at the top of the script in `index.html` **and** `LOCKED_TYPES` at the top of `GoogleAppsScript.js` (the Sheet’s list is the one that is enforced).
- **Dec 2026: Maintenance & Cleaning is no longer locked.** It was taken out of both lists so workers can record slashing / mowing without an admin PIN. **Done by** and **Record completed by** (employee dropdowns) are still required, so each record shows who did it. Records already in the Sheet are not affected; the **Authorised By** column on that tab just stays blank for new rows.
- If a PIN is changed in the Sheet, a record already queued on a phone with the old PIN will be rejected; re-enter it.

## Cloud Sync (Google Sheets)
1. Create a Google Sheet and open Extensions → Apps Script.
2. Paste the code from `GoogleAppsScript.js`.
3. Deploy as Web App (Execute as: Me, Who has access: Anyone).
4. Open `config.json` and paste the Web App URL into `SYNC_URL`. Phones and the report page load this farm default automatically the next time they are opened with signal. Workers do not need to paste the address into **Cloud Sync Settings**.
5. New records appear in the Sheet and stay saved on the phone until they are confirmed.

When you change the Apps Script, use **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy** so the Web App URL stays the same. If you do create a new deployment, paste the new URL into `config.json` once — every phone will pick it up; workers do not have to update it themselves.

A different address can still be saved under **Cloud Sync Settings** on one phone (or on the report page). Tap **Use farm default** to go back to the address in `config.json`.

### Sync key (required from Apps Script version 5)
The Web App URL is public (it is in `config.json`), so the Sheet only accepts records, and only returns data, when the request carries the farm sync key.
- The key is a Script Property called `KINAGIN_TOKEN` (Apps Script editor → Project Settings → Script Properties). Use a long random value, for example 20+ letters and digits.
- Each phone stores the key itself: **Cloud Sync Settings → Farm sync key (required) → Save**, or by scanning the farm **setup QR**. The report page has its own **Sync key** box (**Save URL and key**). The key is kept in that browser only.
- **The key is never put in this repository.** `config.json` holds only the URL; the app no longer reads a `SYNC_KEY` from it.
- **Setup QR (recommended for phones).** Open `setup-qr.html` (from Cloud Sync Settings, tap **Print a setup QR**, or go to `https://chris-coetzee.github.io/kinagin-farm-forms/setup-qr.html`). Paste the key if this computer does not already have it saved, tap **Make QR code**, then **Print A4 sheet**. Anyone who holds that page can sync to the Sheet, so keep it with you. Changing `KINAGIN_TOKEN` in Script Properties revokes the old code; print a new one and scan it on each phone.
  - **App already on the home screen:** open the Kinagin app (the home-screen icon, not Safari) → **Cloud Sync Settings** → **Scan setup QR**, and point the camera at the code. On an iPhone the installed app has its own storage, separate from Safari, so scanning the code with the Camera app will not set the key inside the app.
  - **New iPhone:** scan the code with the Camera app and open it in **Safari**. Tap **Share** → **Add to Home Screen**. Then open the Kinagin icon. If the key is not set yet, use **Cloud Sync Settings** → **Scan setup QR** once in the installed app.
- If the property is not set, the script refuses everything (“fails closed”). If a phone has no key or the wrong key, the Sheet refuses the record, the phone **keeps** it (status “failed”), shows “Sync key missing or wrong” with a **Cloud Sync Settings** button, and sends it on the next **Sync now** after the key is fixed. Nothing is lost.
- `?ping=1` stays open and reports `tokenRequired` and whether a key is configured (never the key itself).
- To change the key: change the Script Property, then enter the new key on every phone and on the report page.

## How to use on a phone
1. Open the GitHub Pages link.
2. Tap the browser menu → “Add to Home Screen” / “Install App”.
3. Use it like a normal app. It works offline after the first load; records wait on the phone and are sent when there is signal.

## Changelog

### Sounds: error buzzer and save ting (cache `kinagin-v31`)
- A short buzzer when a save is blocked (missing required fields, the app's own checks such as missing signatures, unmarked pre-start items, duplicate names, a locked form whose PIN session ended), on a wrong or incomplete PIN, when a numbers-only box refuses a letter, and when **Copy to spray record** is tapped before the Spray Calculator is filled in. Android phones also vibrate. One failed save gives one buzz. Saying "don't save" on a "Save anyway?" question does not buzz.
- A short ting when a record is saved, online or kept on the phone to send later.
- Sounds are made on the phone (Web Audio), so they work offline. **Sounds: On/Off** button at the bottom of every page; the choice is kept on that phone.
- To change which sounds are used, edit `BUZZER_CHOICE` and `TING_CHOICE` at the top of `sounds.js` (options `buzzer-1`..`buzzer-3`, `ting-1`..`ting-3`).
- No Apps Script change. Tests: `node tests/sounds.test.js` and `node tests/sounds-form.test.js`.

### Petrol meter + fuel tank stock (cache `kinagin-v25`, Apps Script version 11)
- **Petrol has its own meter** (installed 14 Dec 2026, starting reading **11**). Petrol + Farm bowser now fills the opening with the last *petrol* closing (locked and green, "Petrol pump opening reading"), exactly like diesel, with the same **Opening Check** flags and no pop-up. Diesel and petrol meters are checked separately. The very first petrol fill-up opens at the starting reading 11 (`Auto from starting meter reading`). Petrol records dated before the meter's start date are ignored.
- **What are you recording?** at the top of the Diesel & Petrol form: *Fuel put into a machine (fill-up)* (as before), *Fuel delivery – the farm tank was filled* (fuel type, litres delivered, optional supplier and docket) or *Tank dip / stock-take* (fuel type, tank – main diesel tank or diesel trailer OM30 –, litres in the tank, how it was measured). Deliveries and dips are saved as their own record type on a new **Fuel Deliveries & Dips** tab, so they never count as fuel used.
- New **Fuel Stock** tab (**Kinagin → Set up fuel stock**): one row per tank – Diesel tank (start 14 Dec 2026, 8,000 L, low warning 1,000 L), Petrol tank (350 L, low warning 50 L, starting meter 11), Diesel trailer (OM30) (capacity 2,000 L, starting litres not known yet). Yellow cells are yours: Start Date (add a time, e.g. `14/12/2026 15:00`, to start part-way through a day), Starting Litres, Tank Capacity, Low Level Warning, Starting Meter Reading.
- **Litres Left** = Starting Litres + deliveries − litres pumped out of that tank since the Start Date. A trailer fill from the bowser comes off the diesel tank **once** and goes into the trailer; the machines listed on the fill and *From the diesel trailer* records come off the trailer only (never the diesel tank again). Jerry can / service station fills and rows with "test" in Notes don't touch a tank. A **dip** resets the balance; the difference from the meters goes in *Variance (L)* / *Stock Check* (within 20 L counts as a match).
- **Level Check** is orange unless it says OK (LOW, below zero, more than the tank holds, starting litres not entered). *Last Dip / Stock-take* is orange when the dip was SHORT or OVER. Also shown: delivered and used since start, used in the last 7 days and this month, last delivery. Under the table: the 20 latest deliveries / dips and litres used per month. Recalculated after every fuel / delivery / dip record, when the tab is edited, and from **Kinagin → Update fuel stock**.
- The fuel form shows the **tank levels** from the Sheet (kept for offline use) at the top; a LOW tank turns the box amber. `?action=lastmeter` also returns `petrol`, `meterStart` and `stock`; `?ping=1` shows `"version":11`, `"petrolMeter":true`, `"fuelStock":true`.
- The report page has a *Fuel Deliveries & Tank Dips* section.
- Tests: `node tests/fuel-stock.test.js` (script) and `node tests/fuel-stock-form.test.js` (phone form, Playwright; screenshots in `/workspace/fuel-stock-preview`).

### Current Readings (cache `kinagin-v19`, Apps Script version 8)
- New **Current Readings** tab: every asset in one list with *Enter km / Enter Hours*; every fuel/service form reading updates the asset's *Form* columns (lower readings are ignored and flagged); *Current km / Hours* = the newest of the two and feeds the Service Schedule, the phones and the report. Kinagin menu: **Set up Current Readings tab**, **Rebuild readings from fuel records**. See "Current Readings" above.
- **Redeploy the Apps Script:** Extensions → Apps Script, replace all the code with the new `GoogleAppsScript.js`, Save, **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy**. Reload the Sheet; the Kinagin menu gets the two new items. `?ping=1` should say `"version":8` and `"readings":true`.
- Phones: close the app fully and reopen with signal so `kinagin-v19` loads.
- Tests: `node tests/readings.test.js` (plus the existing `apps-script` and `chemicals` tests).

### Servicing (form version `FSQ5-2026.12c`, cache `kinagin-v17`, Apps Script version 6)
- Assets, Service Schedule and Service Settings tabs; `?action=assets` / `?action=schedule`; new Machinery Service form (Service Records tab); fuel list from the asset register with required km/hours, low-reading check and service due warnings; Services due on the report page. See "Servicing" above.
- **Redeploy the Apps Script:** open the Sheet → Extensions → Apps Script, replace all the code with the new `GoogleAppsScript.js`, Save, then **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy** (same URL, no `config.json` change). Reload the Sheet: the **Kinagin** menu appears; run **Set up servicing tabs** once (approve the permission prompt). `?ping=1` should now say `"version":6` and `"servicing":true`.
- **Fill the tabs:** open the **Assets** tab → File → Import → Upload `Assets_import.csv` → Import location **Replace current sheet** → Import data. Do the same with `Service_Schedule_import.csv` on the **Service Schedule** tab. Then fill in the intervals and run **Kinagin → Recalculate service schedule**.
- Phones: open the app with signal, close it fully and reopen so `kinagin-v17` loads. Until the script is redeployed the app keeps working with the built-in vehicle list and simply shows no due warnings.

### Phone setup QR (cache `kinagin-v15`)
- A printed setup QR puts the farm sync key on a phone without typing it. The key is carried in a `#setup?key=...` hash so it never reaches a server, then is stripped from the address bar straight away.
- **Scan setup QR** in Cloud Sync Settings (and on the “Sync key missing or wrong” banner) opens the rear camera and reads the code inside the app, which is what an already-installed iPhone app needs.
- `setup-qr.html` draws the code in the browser (no external API) and prints an A4 instruction sheet.
- After merging: on each phone, close the app fully and reopen it with signal so `kinagin-v15` loads. Then print the QR and scan it on every phone that does not yet have the key. No Apps Script change or redeploy is needed for this update.

### Editable employee names (cache `kinagin-v12`, Apps Script version 4)
- New **Employees** tab (`Name`, `Active`) is the source of the name dropdowns on every form. Edit a name there and every phone updates the next time the app is opened with signal.
- The tab is created and filled with the current list the first time it is needed (or run `ensureEmployeesSheet` from the Apps Script editor).
- Phones keep a copy of the list so dropdowns still work offline. Until a phone has fetched the tab, it uses the built-in list.
- After merging: paste the new `GoogleAppsScript.js` into Apps Script, then **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy**. Open the app once with signal on each phone (close it fully and reopen so `kinagin-v12` loads).

### PIN access for the Freshcare registers (cache `kinagin-v11`, Apps Script version 3)
- Name + PIN needed to open and submit Chemical Stock, Calibration, Maintenance & Cleaning, Corrective Actions and Training Register. Visitor Sign-in stays open.
- New **Users** tab, **Authorised By** column, `?action=users` endpoint and server-side check (see “PIN access”).
- After merging: paste the new `GoogleAppsScript.js` into Apps Script, then **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy**, fill in the **Users** tab, then open the app once with signal on each phone (close it fully and reopen so `kinagin-v11` loads). Until the script is redeployed the locked forms show “No PIN users set up yet”.

### December 2026 – Freshcare FSQ5 update (form version `FSQ5-2026.12`)
Every record
- Required **Record completed by** on every form (FSQ5 2.02). It fills in from the operator name and remembers the last name used.
- Each record gets a record ID (`KF-SPRAY-…`), business name, form version and the phone's local save time.
- Default dates now use the phone's local date. Before, records saved before 10 am Queensland time defaulted to yesterday's date.
- Staff names come from the **Employees** tab in the Sheet (with a built-in fallback list in the app).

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
- **No pop-up for a mismatched opening** (owner, 10 Dec 2026): the record is saved and the difference is flagged in **Opening Check** (orange) and in the report.
- **Diesel trailer** (cache `kinagin-v24`, Apps Script version 10): **Filled from** has two new diesel-only choices:
  - *Diesel trailer – fill the trailer from the bowser*: the trailer is filled from the farm bowser, so the bowser opening / closing readings are used and the opening is auto-filled as usual. The "Vehicle or machine" box is replaced by **destination lines**: one line per machine that gets diesel (at least one), each with **Machine** (required), **Litres** (required, numbers only) and the machine's **hours** (or **km**) reading (required, numbers only). **+ Add another machine** adds a line. The trailer is filled once from the bowser, so there is still one bowser opening / closing pair per record.
  - *From the diesel trailer (into a machine)*: diesel taken from the trailer and put into a machine; no bowser readings.
  - For every machine, the hour meter (or odometer, km, for a road vehicle) is **required**. If the Assets tab says the machine's Meter is `none`, no reading is asked. Otherwise a tick box **No meter installed on this machine** lets the worker skip it. *From the diesel trailer (into a machine)* is still one machine per record.
  - **Litres split**: the lines' litres should add up to the bowser fill (closing minus opening). If they differ by more than 0.5 L the record still saves (no pop-up) and the Sheet's **Litres Split Check** says `Litres split doesn't match fill: machines 280 L, bowser fill 300 L (-20 L)` in orange.
  - New columns at the end of *Diesel & Petrol*: **Diesel Trailer**, **Destination Machine**, **Destination Asset ID**, **Machine Meter** (`hours`, `km` or `No meter installed`, one per machine, joined with `; `), **Destination Machines** (readable, e.g. `T6 Kubota M7040 – 120 L – 3420 h; EX1 Sumitomo – 80 L – No meter installed`) and **Litres Split Check**. The record's Vehicle and Asset ID are the first machine. **Every** machine's reading goes to Current Readings (and *Rebuild current readings* reads the extra machines back out of Destination Machines). The report shows the same columns.
- **Diesel opening reading is filled in for you** (cache `kinagin-v23`, Apps Script version 9): choosing Diesel + Farm bowser fills the opening with the last diesel closing reading, locked and green. The phone gets it from the Sheet (`?action=lastmeter`, needs the sync key), uses its own newest saved record if that is newer, and keeps the last answer for when there is no signal. A button, "The meter shows something different – I will type it", unlocks the box. Petrol is not filled in (its readings are not one continuous meter).
- The Sheet's new **Opening Check** column (end of the *Diesel & Petrol* tab, orange when it needs a look): `Auto from last closing` and `Matches last closing` are fine. `Manually changed (last closing was 93760)`, `No previous closing` and `Last closing looked wrong (914374) - opening typed by hand` are highlighted. Records from an older phone app get `Checked by Sheet: ...` instead. Kinagin menu: **Set up fuel meter check** (highlight) and **Check diesel & petrol openings (all records)** (fills the blank older rows).
- Odometer and engine hours take **numbers only** (digits; hours may have one decimal point), with a number keypad on phones. Letters are stripped as they are typed or pasted, and the form refuses to save if any are left. The script also stores Odometer, Engine Hours, Opening/Closing Total and Litres as plain numbers (letters like "km" are removed and a note is added to Notes). The Machinery Service form works the same way.
- Separate odometer (km) and engine hours fields; the old Hours/Odo column still gets both.

Other forms
- Irrigation: water source (required) and volume.
- Fertiliser: method list, batch, rate with unit, total quantity, equipment, and wind for broadcast or foliar applications (FSQ5 12.11).
- Insect: “possibly exotic pest” tick box with the Exotic Plant Pest Hotline 1800 084 881 (FSQ5 21.04). Trap photos are stored at about 2048 px (JPEG quality 0.85) so small insects stay visible when printed. Other form photos stay at the smaller 1024 px / 120 KB size.
- New forms: Chemical Stock, Calibration, Maintenance & Cleaning, Corrective Actions & Complaints (a CAR can only be closed when the fix is verified effective), Training Register, Visitor Sign-in.

Apps Script (version 2)
- New columns are added at the **end** of existing tabs, so older rows keep their columns. New tabs are created for the new forms.
- Duplicate protection: a record sent twice is only written once (checked against FullRecords).
- A lock stops two phones writing at the same moment, and text starting with `=` is stored as text, not a formula.
- `?ping=1` reports the script version, so phones only re-send older records once version 2 is running.

Report page
- New report types, correct HTML escaping, local dates, and the sync key when one is set.
- Insect Reports print each trap photo on its own A4 portrait page, almost filling the sheet, with that trap's details on the same page. A summary table stays at the top. Tap a photo on screen to open it full size. Synced photos are loaded from Google Drive at full stored size (the Sheet only holds a Drive link, not the image itself).

### December 2026 – FSQ5 records and sync key (form version `FSQ5-2026.12b`, cache `kinagin-v13`, Apps Script version 5)
- **Sync key required** (see “Sync key” above).
- **New forms:** Chemical Authorisation 🔒, Complaints 🔒, Bait Station Check, Pest Sighting, Packing Record, Process Monitoring, Compost Treatment. Each has its own tab; the columns follow the order of the matching FSQ5 form so a tab can be copied straight onto the form.
- **New fields:** spray, fertiliser, harvest and training sign-offs (name + time on the phone); fertiliser exclusion period; harvest earliest harvest date, packing date and release for sale; chemical permit number / expiry and container size; calibration equipment ID and location; maintenance slashing / mowing by block; corrective action completion and responsibility.
- New columns are only added at the **end** of the existing tabs, so old rows and old phones keep working.
- Offline queue, PIN locks and duplicate protection work the same on the new forms.
- **Excel export:** `tools/fsq5-export` fills the official Freshcare FSQ5 Excel templates from the Sheet (see its README).

## After merging this update (version 5 rollout)
Phones with the new app keep working against the old (version 4) script, which ignores the key, so the app can update first. Do the steps in this order:
1. Merge the pull request. GitHub Pages republishes the app within a few minutes.
2. Open the Google Sheet → Extensions → Apps Script → **Project Settings → Script Properties → Add script property**: name `KINAGIN_TOKEN`, value = a new long random key. Keep the key somewhere safe (not in the repo, not in the Sheet).
3. In the editor, replace all of the code with the new `GoogleAppsScript.js` and save.
4. **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy.** Use the same deployment so the URL in `config.json` stays the same.
5. On each phone: open the app with signal, close it fully and open it again (cache `kinagin-v13`). Open **Cloud Sync Settings**, enter the key in **Farm sync key (required)**, tap **Save**, then go to **View Saved Records** and tap **Sync now**. Records saved while the key was missing are sent now.
6. On the computer used for reports: open `report.html`, enter the key in **Sync key** and tap **Save URL and key**.
7. Check the new tabs appear in the Sheet after the first record of each new form.

### Earlier update steps (version 2)
1. Merge the pull request. GitHub Pages republishes the app within a few minutes.
2. Open the Google Sheet → Extensions → Apps Script. Replace all of the code with the new `GoogleAppsScript.js`, then save.
3. **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy.** Do not create a new deployment, or the URL would change. If the URL does change, paste the new one into `config.json` once; phones update themselves.
4. Paste the current Web App URL into `SYNC_URL` in `config.json` if it is not already there. (From version 5 the `KINAGIN_TOKEN` sync key is required; see the version 5 rollout above. Never put the key in `config.json`.)
5. On each phone, open the app with signal, close it fully and open it again so the new version (cache `kinagin-v8`) loads. Check the new forms appear.
6. On each phone, open **View Saved Records** and tap **Sync now**. Older records show “Older record – not confirmed” until the version 2 script confirms them; duplicates are skipped by the sheet.
7. Only use **Clear All Data** after every record shows “In Google Sheet”, or after exporting.

## Machinery Pre-start and machinery faults (version 15)

- New open form **Machinery Pre-start** under Fuel & Machinery. Pick the machine, operator and date, optional km / hours (these update Current Readings). Mark all 8 checklist items OK, Fault or N/A.
  If any item is Fault, describe it, optionally add a photo, and choose "Safe to use (minor fault)" or "Unsafe — tagged out (do not use)".
  When the chosen machine already has open faults, a warning banner shows them (with TAGGED OUT when unsafe).
- Every faulty pre-start adds one row to the new **Machinery Faults** tab (Fault ID FLT-yyyymmdd-xxxxx, Status Open, orange row). Every check is logged on **Machinery Pre-starts** (Pre-start Check is orange when there is a fault).
- **Machinery Service** shows the chosen machine's open faults at the top, each with a "Fixed in this service" tick. Saving marks the ticked faults Fixed (date, done by, work done, service record) and clears their orange; unticked faults stay Open.
  The new service type **Fault repair** records a repair without resetting any scheduled service.
- Report page: new **Open machinery faults** button lists every open fault on the farm.
- Script version 15 (ping reports prestart:true and faults:true), app cache kinagin-v29. Paste the new script and redeploy as a new version. No setup menu is needed: both tabs are made automatically.

## Insect report loading and printing (version 16, cache kinagin-v33)
- The Report page loads only the selected form, without embedded photos. Tick **Include photos and signatures**, or press **Show trap photos**, to load full-size photos for the filtered records in small batches.
- Printing uses the same page (no popup) and waits for photos. If the browser needs another tap, press **Print now / Save as PDF**.
- Requires Apps Script version 16. Paste the new script and deploy it as a new version of the existing deployment. No Sheet changes or setup menu are needed.
- Test: node tests/insect-report-form.test.js
