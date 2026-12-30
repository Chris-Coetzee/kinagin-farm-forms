/**
 * Kinagin Farm Forms – Google Apps Script (version 2, Freshcare FSQ5 update)
 *
 * One tab per form type. New columns are only ever added at the RIGHT-HAND END
 * of an existing tab, so older rows stay lined up with their headings.
 *
 * Version 2 adds:
 *  - Record ID, Completed By, Business, Form Version and Saved On Phone on every row
 *  - duplicate protection: a record that is sent twice (phone retry) is only written once
 *  - a lock so two phones syncing at the same moment cannot interleave rows
 *  - new tabs: Chemical Stock, Calibration, Maintenance & Cleaning,
 *    Corrective Actions, Training Register, Visitor Log
 *  - optional sync key (made REQUIRED in version 5, see below)
 *
 * Version 3 adds name + PIN access control for the Freshcare registers and logs:
 *  - a 'Users' tab (Name, PIN, Role, Active) is created if it is missing. Roles: admin or worker.
 *    Only an active admin can submit to a locked form (LOCKED_TYPES below).
 *  - GET ?action=users returns {name, role, hash} for active users, where hash is a salted
 *    SHA-256 of the PIN. PINs themselves never leave the Sheet.
 *  - locked-form records must carry authName + authHash matching an active admin, otherwise they
 *    are rejected with code 'auth' (the phone keeps them and shows the error)
 *  - an 'Authorised By' column is added at the end of the locked tabs
 *
 * Version 4 adds an editable Employees tab for the name dropdowns on every form:
 *  - an 'Employees' tab (Name, Active) is created if it is missing or empty, and seeded
 *    once with the names that were previously hardcoded in the app.
 *  - GET ?action=employees returns the active names. The same optional sync key as
 *    ?action=users is required when KINAGIN_TOKEN is set.
 *  - ?ping=1 reports employees:true. Edit names in the Sheet; phones update the next
 *    time they have signal with the app open.
 *
 * Version 5 (FSQ5 records + Excel export):
 *  - the sync key is REQUIRED. Set Project Settings > Script Properties > KINAGIN_TOKEN.
 *    Without it every record and every data request is refused (code 'nokey'); a wrong
 *    or missing key on a phone is refused with code 'key'. The phones keep those
 *    records and resend them once the key is entered. ?ping=1 stays open (no data).
 *  - new forms, each on its own tab, columns in the order of the official FSQ5 form:
 *    Chemical Authorisation (S11), Bait Stations and Pest Sightings (S19), Complaints (M4),
 *    Packing Record (P27), Process Monitoring (P26), Compost Treatment (S12 Treatment Record).
 *  - extra FSQ5 columns on existing tabs (permit, equipment ID/location, exclusion period,
 *    EHD/packing/release, CAR completion dates, slashing blocks) and a name + time
 *    sign-off column on spray, fertiliser, harvest and training. Always added at the end.
 *  - Chemical Authorisation and Complaints are locked forms (admin name + PIN).
 *
 * Version 6 (servicing, Dec 2026):
 *  - 'Assets' tab = master list from the asset register (one row per asset, found by heading,
 *    so a daily connector job can overwrite it). 'Service Schedule' tab = one row per asset and
 *    service type with intervals in days / km / hours (whichever comes first), last service,
 *    current readings and worked-out Next Due / Left / Status. 'Service Settings' holds the
 *    "due soon" limits (14 days, 250 km, 25 hours). All three are created if missing.
 *  - GET ?action=assets returns assets + schedule + settings (?action=schedule is the same).
 *    Same sync key as ?action=employees. ?ping=1 reports assets:true and servicing:true.
 *  - new 'service' form on its own tab 'Service Records' (open form, no PIN).
 *  - fuel and service records update Current km / hours (never lowered) and a service record
 *    resets Last Service of its schedule row. Fuel rows get Asset ID, Reading Lower Than Last and
 *    Service Warning columns at the end. Older fuel names are matched to an Asset ID where clear.
 *  - Kinagin menu: Set up servicing tabs / Recalculate service schedule. Editing the schedule
 *    by hand recalculates it (simple onEdit trigger).
 *
 * Version 7 adds the spray product list ("Chemicals" tab) so a spray record can be filled in by picking a product:
 *  - a 'Chemicals' tab is created and seeded with the farm's chemical table when it is missing or empty.
 *    One row per product; edit or add rows in the Sheet, set Active to 'no' to hide one.
 *  - GET ?action=chemicals returns the active products. Same sync key as ?action=employees.
 *    ?ping=1 reports chemicals:true.
 *  - spray records gain 'Active Ingredients' and 'Chemical Groups' columns (added at the end of the tab).
 *
 * Version 8 adds the 'Current Readings' tab (one row per asset in the Assets tab):
 *  - type a km or hours reading in 'Enter km' / 'Enter Hours' (the date fills in by itself);
 *  - every Diesel & Petrol (and Machinery Service) record updates that asset's 'Form km / Form Hours',
 *    with the date and who entered it. A lower reading never replaces a higher one: it is ignored and
 *    flagged in 'Form Check';
 *  - 'Current km / Current Hours' = the newest of typed and form readings (the higher one if the form
 *    reading is newer but lower than what you typed). The Service Schedule and the phones/report use it;
 *    the Service Schedule's Current columns are filled in from it (type readings on Current Readings).
 *  - new assets in the Assets tab get a row (on every fuel/service record, when the Sheet is opened,
 *    when Assets is edited by hand, and from the Kinagin menu).
 *  - Kinagin menu: 'Set up Current Readings tab' and 'Rebuild readings from fuel records'.
 *  - ?action=assets also returns 'readings'. ?ping=1 reports readings:true.
 *
 * Version 9 (diesel opening meter + number-only readings):
 *  - GET ?action=lastmeter (sync key needed) returns the most recent Diesel record's Closing Total, so the
 *    fuel form can fill in the next Opening reading by itself. ?ping=1 reports lastMeter:true.
 *  - 'Diesel & Petrol' gets an 'Opening Check' column at the end: 'Auto from last closing', 'Matches last
 *    closing', 'Manually changed (last closing was X)', 'No previous closing', ... Anything that is not
 *    Auto/Matches is highlighted orange. If an older phone app sends no check, the Sheet works it out itself.
 *  - Kinagin menu: 'Set up fuel meter check' (re-applies the highlight) and 'Check diesel openings (all records)'
 *    (fills the Opening Check column for older rows that are still blank).
 *  - Odometer, Engine Hours, Opening/Closing Total and Litres are stored as plain numbers: letters such as
 *    "km" or "hrs" are stripped (a note is added to the record's Notes when something was removed).
 *
 * Version 10 (diesel trailer):
 *  - The fuel form's "Filled from" gets "Diesel trailer – fill the trailer from the bowser" (a bowser meter record, so
 *    the opening auto-fill applies) and "From the diesel trailer (into a machine)" (no bowser meter).
 *  - 'Diesel & Petrol' gets 'Diesel Trailer', 'Destination Machine', 'Destination Asset ID' and 'Machine Meter' columns
 *    at the end. 'Machine Meter' says 'No meter installed' when the reading was skipped.
 *  - A mismatched diesel opening is saved without a pop-up; it is flagged in 'Opening Check'.
 *  - A trailer fill can go to SEVERAL machines. Each line has a machine, litres and its hour (or km) reading. The Sheet
 *    gets 'Destination Machines' (e.g. "T6 Kubota M7040 – 120 L – 3420 h; EX1 Sumitomo – 80 L – No meter installed")
 *    and 'Litres Split Check' (orange when the lines' litres differ from the bowser fill by more than 0.5 L; the record is
 *    still saved). The record's Vehicle / Asset ID are the first machine. EVERY machine's reading goes to Current
 *    Readings, and 'Rebuild current readings' reads the extra machines back out of 'Destination Machines'.
 *
 * Version 11 (petrol meter + fuel tank stock, Dec 2026):
 *  - Petrol now has its own pump meter (separate from the diesel bowser). The petrol opening reading fills in from the
 *    last PETROL closing, with the same Opening Check flags as diesel. Each fuel's meter is checked on its own.
 *  - A starting meter reading per fuel can be set on the 'Fuel Stock' tab (petrol: 11 at 14/12/2026 15:20, the default until the
 *    tab exists). Meter records dated before it are ignored for that fuel, and the first record after it is checked against it.
 *  - GET ?action=lastmeter now also returns 'petrol', 'meterStart' and 'stock' (litres left per tank). ?ping=1 reports
 *    petrolMeter:true and fuelStock:true.
 *  - New 'Fuel Stock' tab (Kinagin > Set up fuel stock): one row per tank (Diesel tank, Petrol tank, Diesel trailer (OM30))
 *    with Start Date, Starting Litres, Tank Capacity, Low Level Warning and Starting Meter Reading (yellow, yours) and the
 *    worked-out Litres Left, Level Check (orange unless OK), deliveries, litres used (since start, last 7 days, this month),
 *    last delivery and last dip. Under the table: recent deliveries / dips and litres used per month.
 *    Litres Left = Starting Litres + deliveries - litres pumped out of that tank since the Start Date. Filling the diesel
 *    trailer from the bowser comes off the diesel tank once and goes into the trailer; the machines listed on that fill and
 *    "From the diesel trailer" records come off the trailer only. Jerry can / service station fills do not touch a tank.
 *  - New record type 'fuelstock' (tab 'Fuel Deliveries & Dips'), sent by the Diesel & Petrol form's "What are you
 *    recording?" choice: a fuel delivery (adds to the tank) or a tank dip / stock-take (resets the balance; the difference
 *    from the meters is written in 'Variance (L)' and 'Stock Check').
 *  - The Fuel Stock tab is recalculated after every fuel / delivery / dip record, when its yellow cells are edited, and from
 *    Kinagin > Update fuel stock.
 * Version 12 (ICA-30 Hard Condition of Avocados):
 *  - Three PIN-locked forms: Grower Declaration (tab 'Grower Declarations'), 'ICA-30 Harvest & Storage Register' and
 *    'ICA-30 Picker Training Register'. Only Users-tab people with ICA-30 access can submit or read them back
 *    ('ICA-30 Access' column: Y / N; blank = admins only). Kinagin menu: 'Set up ICA-30 tabs'.
 *  - 'Register Check' (stored > 24 h after harvest, inspection missing, disposal missing) and 'Declaration Check'
 *    (lines not matching a register lot) are orange when they do not start with "OK".
 *  - GET ?action=ica30lots (sync key + name + PIN hash with access) lists harvest lots for the declaration.
 *
 * Version 13 (fuel deliveries / tank dips locked, Dec 2026):
 *  - 'fuelstock' records (tab 'Fuel Deliveries & Dips') now come from the locked 'Fuel Delivery / Tank Dip' form in the
 *    Manager / Locked forms hub. They need an active admin's name + PIN, like the Freshcare registers. Older phone apps that
 *    still send deliveries / dips from the Diesel & Petrol form (no PIN) are refused with code 'auth'.
 *
 * Version 14 (multi-person training sessions, Dec 2026):
 *  - The Training Register form sends ONE record per session with an 'attendees' list (name, signature, certificate no.,
 *    sign-off) plus the topics ticked (Freshcare 4.2 / ICA-30 / farm). The script writes one row per person, all with the same
 *    'Session ID': 'Trainee', 'Topic' (topics joined with ;), 'Topic Source', 'Other Topic', 'Trainer / Provider', 'Expiry',
 *    'Certificate No.', 'Trainee Sign-off' (name + phone time, as before), 'Trainee Signature' (drawn, stored like the ICA-30
 *    signatures), 'Attendee No', 'Attendees In Session'. A new 'Training Check' column is orange unless it starts with OK
 *    (no signature; chemical users course without a certificate number; expiry before the training date).
 *  - The ICA-30 Picker Training Register also saves the topics ticked ('Topics Covered', 'Other Topic').
 *  - Older phone apps still send one trainee per record; that is written exactly as before. New columns are added at the end
 *    of the existing tabs automatically. ?ping=1 reports trainingSessions:true.
 *
 * After pasting this code: Deploy > Manage deployments > Edit (pencil) >
 * Version: New version > Deploy. Keep the same deployment so the URL does not change.
 */

var SCRIPT_VERSION = 16;

var SHEET_NAMES = {
  'spray': 'Spray Records',
  'insect': 'Insect Reports',
  'irrigation': 'Irrigation',
  'fertigation': 'Fertigation',
  'harvest': 'Harvesting',
  'fuel': 'Diesel & Petrol',
  'chemical': 'Chemical Stock',
  'calibration': 'Calibration',
  'maintenance': 'Maintenance & Cleaning',
  'car': 'Corrective Actions',
  'training': 'Training Register',
  'visitor': 'Visitor Log',
  'chemauth': 'Chemical Authorisation',
  'bait': 'Bait Stations',
  'pestsighting': 'Pest Sightings',
  'complaint': 'Complaints',
  'packing': 'Packing Record',
  'process': 'Process Monitoring',
  'compost': 'Compost Treatment',
  'service': 'Service Records',
  'fuelstock': 'Fuel Deliveries & Dips',
  'prestart': 'Machinery Pre-starts'
};

// Forms that need an active admin's name + PIN. Keep in step with LOCKED_FORMS in index.html.
// (These are the form types, not the tab names.)
// Maintenance & Cleaning is open (no PIN) so workers can record slashing / mowing themselves (Dec 2026).
var LOCKED_TYPES = ['chemical', 'calibration', 'car', 'training', 'chemauth', 'complaint', 'fuelstock']; // fuelstock = admins only (Dec 2026)

var USERS_SHEET = 'Users';
var USERS_HEADERS = ['Name', 'PIN', 'Role', 'Active'];

var EMPLOYEES_SHEET = 'Employees';
var EMPLOYEES_HEADERS = ['Name', 'Active'];
// Seeded once when the tab is missing or empty. Keep in step with PEOPLE in index.html.
var SEED_EMPLOYEES = [
  'Anthony Abednico', 'Asinate Koyamaibole', 'Bill Atyson', 'Bride Bill',
  'Chris Coetzee', 'Fabian Young', 'James Ruben', 'Jason Halo', 'Jeffrey Zhou',
  'Jialiang Ge', 'Joanna J', 'John S', 'Jolly L', 'Julian Walsae', 'Ken Liang',
  'Lingda Wei', 'Maurice Joel', 'Michael Willie', 'Philimon Bakon', 'Sheng Wei',
  'Steven Si', 'Wayne Taylor', 'Yiling Liu', 'Yuxiu Tang'
];

// Added to the end of every tab
var COMMON_TAIL = ['Record ID', 'Completed By', 'Business', 'Form Version', 'Saved On Phone'];

// Version 5 columns: [Sheet heading, record field]. For the original tabs these come after
// the existing columns (so they are appended at the end of a tab that already exists).
// For the new tabs they ARE the columns, in the order of the official FSQ5 form.
var V5_FIELDS = {
  spray: [['Operator Sign-off', 'signOff']],
  fertigation: [['Exclusion Period (days)', 'exclusionPeriod'], ['Operator Sign-off', 'signOff']],
  harvest: [['Earliest Harvest Date (EHD)', 'ehd'], ['Packing Date', 'packingDate'],
    ['Inspected and Approved for Release', 'releaseApproved'], ['Released By', 'releasedBy'], ['Release Date', 'releaseDate'],
    ['Recorder Sign-off', 'signOff']],
  chemical: [['Permit No.', 'permitNo'], ['Permit Expiry', 'permitExpiry'], ['Container Size', 'containerSize']],
  calibration: [['Equipment ID', 'equipmentId'], ['Equipment Location', 'equipmentLocation']],
  maintenance: [['Blocks', 'blocks'], ['Crop', 'crop']],
  car: [['Short-term Fix Completed', 'shortFixDone'], ['Long-term Fix Responsible', 'longFixResponsible'], ['Long-term Fix Completed', 'longFixDone']],
  training: [['Trainee Sign-off', 'signOff'],
    // Version 14: one session, many people (one row each)
    ['Session ID', 'sessionId'], ['Topic Source', 'topicSources'], ['Other Topic', 'topicOther'], ['Attendee No', 'attendeeNo'],
    ['Attendees In Session', 'attendeeCount'], ['Trainee Signature', 'traineeSignature'], ['Training Check', 'trainingCheck']],
  // S11 Chemical Authorisation Record
  chemauth: [['Authorised Person', 'authorisedPerson'], ['Storage (Y/N)', 'authStorage'], ['Handling (Y/N)', 'authHandling'],
    ['Application (Y/N)', 'authApplication'], ['Disposal (Y/N)', 'authDisposal'], ["Supervisor's Signature", 'supervisorSignOff'],
    ['Date', 'date'], ['Person Responsible For Chemicals', 'responsiblePerson']],
  // S19 Bait Station Record
  bait: [['Date', 'date'], ['Area / Bait Station', 'areaStation'], ['Result', 'result'], ['Action Taken', 'actionTaken'], ['Checked By', 'checkedBy']],
  // S19 Pest Sighting Record
  pestsighting: [['Date', 'date'], ['Location of Sighting', 'location'], ['Pest Sighted / Activity', 'pest'],
    ['Name of Person Reporting', 'reportedBy'], ['Action Taken', 'actionTaken'], ['Completed By', 'completedBy']],
  // M4 Complaint Record (sections 1-5)
  complaint: [['Complaint Number', 'complaintNo'], ['Date and Time Received', 'receivedAt'], ['Received By', 'receivedBy'],
    ['How Received', 'howReceived'], ['Customer / Complainant', 'customer'], ['Contact Details', 'contact'],
    ['Produce / Variety', 'produce'], ['Batch, Lot or Date Code', 'lotCode'], ['Date Supplied', 'dateSupplied'],
    ['Quantity Affected', 'quantityAffected'], ['Complaint Type', 'complaintType'], ['Immediate Risk?', 'immediateRisk'],
    ['Details of Feedback or Complaint', 'details'],
    ['Person Investigating', 'investigator'], ['Investigation Started', 'investigationStarted'],
    ['Customer Requirements Checked?', 'requirementsChecked'], ['Food-safety Risk Identified?', 'riskIdentified'],
    ['What Was Checked', 'whatChecked'], ['What Was Found', 'findings'], ['Other Produce or Customer Affected?', 'otherAffected'],
    ['Happened Before?', 'happenedBefore'],
    ['Action Required?', 'actionRequired'], ['CAR Required?', 'carRequired'], ['CAR Number', 'carNumber'],
    ['Person Responsible', 'actionResponsible'], ['Immediate Action Taken', 'immediateAction'],
    ['Further Action to Prevent Recurrence', 'furtherAction'], ['Action Due Date', 'actionDue'],
    ['Action Completed Date', 'actionCompleted'], ['Effectiveness Checked By', 'effectivenessBy'], ['Date Checked', 'effectivenessDate'],
    ['Response Provided By', 'responseBy'], ['Response Date', 'responseDate'], ['How Customer Was Advised', 'responseHow'],
    ['Customer Accepted Response?', 'responseAccepted'], ['Response Provided to Customer', 'responseText'],
    ['Complaint Status', 'status'], ['Closed By', 'closedBy'], ['Date Closed', 'dateClosed'],
    ['Evidence / Record Location', 'evidenceLocation'],
    ['Included in Complaint Review?', 'inReview'], ['Review Date', 'reviewDate'], ['Recurring Issue Identified?', 'recurring'],
    ['Further Action / CAR Reference', 'reviewAction'], ['Date', 'date']],
  // P27 Packing Record
  packing: [['Packing Date', 'date'], ['Pack Type', 'packType'], ['Packaging Material', 'packagingMaterial'],
    ['Supplier Business Name', 'supplier'], ['Receival Date', 'receivalDate'], ['Batch ID Code', 'batchId'],
    ['Quantity / Units', 'quantity'], ['Customer and/or Destination', 'destination'], ['Dispatch Date', 'dispatchDate'],
    ['Completed By', 'completedBy']],
  // P26 Process Monitoring Record (session details, chemical details, monitoring record)
  process: [['Date', 'date'], ['Equipment', 'equipment'], ['Line', 'line'],
    ['Chemical Name', 'chemicalName'], ['Tank Size', 'tankSize'], ['Tank Mixing Rate', 'mixingRate'],
    ['Chemical Batch / DOM', 'chemicalBatch'], ['WHP', 'whp'], ['Application Method', 'applicationMethod'],
    ['Start Time', 'startTime'], ['Finish Time', 'finishTime'], ['Product Treated', 'productTreated'],
    ['Rate of Application', 'rate'], ['Quantity Applied', 'quantityApplied'], ['Contact Time (secs)', 'contactTime'],
    ['Monitoring Results', 'monitoringResults'], ['Process Adjustments', 'adjustments'], ['Name of Worker', 'worker']],
  // S12 Fertilisers and Soil Additives Treatment Record (batch header, monitoring log, verification)
  compost: [['Entry Type', 'entryType'], ['Treatment Site / Pile ID', 'site'], ['Batch ID', 'batchId'],
    ['Estimated Batch Quantity', 'batchQuantity'], ['Treatment Start Date', 'startDate'], ['Treatment End Date', 'endDate'],
    ['Composition and Feedstock Sources', 'composition'], ['Treatment Method and Process Reference', 'method'],
    ['Process Limits and Monitoring Schedule', 'limits'], ['Person Responsible for Treatment', 'responsible'],
    ['Date', 'date'], ['Time', 'time'], ['Cycle / Stage', 'stage'], ['Monitoring Point', 'point'],
    ['Temperature (°C)', 'temperature'], ['Turn / Process Action', 'action'],
    ['Other Readings, Deviations and Actions', 'otherReadings'], ['Operator', 'operator'],
    ['Process Limits Met? Evidence Checked', 'limitsMet'], ['Deviations, Corrective Actions and Outcome', 'deviations'],
    ['Lab, Sampling Date and Report Reference', 'labReference'], ['E. coli (cfu/g)', 'ecoli'],
    ['Salmonella (per 25 g)', 'salmonella'], ['Batch Decision and Conditions', 'decision'],
    ['Reviewed By', 'reviewedBy'], ['Review Date', 'reviewDate']]
};
var V5_NEW_TYPES = ['chemauth', 'bait', 'pestsighting', 'complaint', 'packing', 'process', 'compost'];

// ---- Version 6: servicing (Assets, Service Schedule, Service Records) ----
// Assets is the master list from the asset register. Keep it to one heading row + one row per
// asset so a daily connector job can simply overwrite the whole tab. Columns are found by their
// heading, so the order may change; extra columns are ignored.
var ASSETS_SHEET = 'Assets';
var ASSETS_HEADERS = ['Asset ID', 'Name', 'Type', 'Group', 'Make', 'Model / Description', 'Year', 'Rego',
  'Serial / VIN', 'Fuel Type', 'Register Status', 'Selectable', 'Uses Fuel', 'Meter', 'Track Service',
  'Location', 'Register Sheet', 'Notes'];
var ASSET_KEYS = {
  'Asset ID': 'id', 'Name': 'name', 'Type': 'type', 'Group': 'group', 'Make': 'make', 'Model / Description': 'model',
  'Year': 'year', 'Rego': 'rego', 'Serial / VIN': 'serial', 'Fuel Type': 'fuelType', 'Register Status': 'status',
  'Selectable': 'selectable', 'Uses Fuel': 'usesFuel', 'Meter': 'meter', 'Track Service': 'trackService',
  'Location': 'location', 'Register Sheet': 'registerSheet', 'Notes': 'notes'
};
// One row per asset and service type. Intervals: days, km and/or hours (whichever comes first).
// The last eight columns are worked out by this script (after every fuel/service record, when
// the tab is edited by hand, and from the Kinagin menu). Do not type in them.
var SCHEDULE_SHEET = 'Service Schedule';
var SCHEDULE_HEADERS = ['Asset ID', 'Asset Name', 'Service Type', 'Interval Days', 'Interval km', 'Interval Hours',
  'Last Service Date', 'Last Service km', 'Last Service Hours', 'Current km', 'Current Hours',
  'Reading Date', 'Reading Source', 'Next Due Date', 'Next Due km', 'Next Due Hours',
  'Days Left', 'km Left', 'Hours Left', 'Status', 'Due Reason', 'Notes'];
var SCHEDULE_KEYS = {
  'Asset ID': 'assetId', 'Asset Name': 'assetName', 'Service Type': 'serviceType', 'Interval Days': 'intervalDays',
  'Interval km': 'intervalKm', 'Interval Hours': 'intervalHours', 'Last Service Date': 'lastDate',
  'Last Service km': 'lastKm', 'Last Service Hours': 'lastHours', 'Current km': 'currentKm', 'Current Hours': 'currentHours',
  'Reading Date': 'readingDate', 'Reading Source': 'readingSource', 'Next Due Date': 'nextDate', 'Next Due km': 'nextKm',
  'Next Due Hours': 'nextHours', 'Days Left': 'daysLeft', 'km Left': 'kmLeft', 'Hours Left': 'hoursLeft',
  'Status': 'status', 'Due Reason': 'reason', 'Notes': 'notes'
};
var SCHEDULE_CALC = ['Next Due Date', 'Next Due km', 'Next Due Hours', 'Days Left', 'km Left', 'Hours Left', 'Status', 'Due Reason'];
var SERVICE_SETTINGS_SHEET = 'Service Settings';
var SERVICE_SETTINGS_HEADERS = ['Setting', 'Value', 'What it means'];
var SERVICE_SETTINGS_ROWS = [
  ['Due soon - days', 14, 'Show "Due soon" when a date-based service is this many days away or less'],
  ['Due soon - km', 250, 'Show "Due soon" when a km-based service is this many km away or less'],
  ['Due soon - hours', 25, 'Show "Due soon" when an hours-based service is this many hours away or less']
];
// Fuel vehicle names used by the app before December 2026, so older records still find their asset.
// The two MF5711SL tractors (T8/T9) shared one name, so that name is left out on purpose.
var LEGACY_FUEL_NAMES = {
  '2022 great wall cannon': 'v1', '2022 great wall cannon (previously 422fy9': 'v2', '2018 toyota hilux': 'v3',
  '2017 ford ranger': 'v4', '2016 ford ranger 3.2 (4x4), pu xls, pxii, dual cab utility': 'v5', '1991 toyota landcruiser': 'v6',
  '2013 toyota hilux ute': 'v7', '2013 toyota hilux sr (4x4), kun26r, my12, c/chas': 'v8',
  '2010 toyota camry hybrid, ahv40r, 4d sedan': 'v9', '2005 holden rodeo lx, ra, c/chas (previously ato13b)': 'v10',
  '2000 mazda bravo': 'v11', '1988 toyota landcruiser hj75': 'v12', 'holden rodeo': 'v13', 'old holden rodeo': 'v14',
  'international tip truck': 'v17', 'ud cwah5 truck': 'v20', 'yamaha agbike 2000': 'v24', 'yu1004-1': 'T1', 'yu1004': 'T2',
  'john deere 7r 230': 'T3', 'massey ferguson 5711es.d4': 'T4', 'john deere 6110m': 'T5', 'john deere 3038r': 'T6',
  'iseki tg6490': 'T7', 'new holland t7060': 'T10', 'massey ferguson 275': 'T11', 'n9400 trx': 'T12', 'fendt 714': 'T13',
  'stx 375 steiger': 'T14', 'john deere 6620': 'T15', 'new holland tm165 4wd cab tractor': 'T16',
  'ford 5000 special cane tractor': 'T17', 'john deere 3140 tractor': 'T20', 'shibaura 8340 tractor': 'T21',
  'john deere 6110': 'T22', 'john deere 8450': 'T23', 'ford 5000 tractor': 'T24', 'john deere 710g backhoe': 'BH1',
  'komatsu dump truck hd200 no. 2': 'DT1', 'komatsu dump truck hd200 no. 3': 'DT2', 'caterpillar 12g grader': 'MG1',
  'grader 2153': 'MG2', 'dynapac roller ca251 / ca30d': 'RO1', 'roller and roller and drum': 'R02',
  'caterpillar 615 elevating motor scraper': 'SC1', 'woodchipper': 'WH1', 'gt26 deluxe yanmar 10hp 3600rpm': 'WH2',
  'sawdust machine': 'WH3', 'jlg scissor lift 7.7m': 'SL1', 'pressure washer': 'WS16'
};
// Version 6 columns added at the end of existing tabs: [Sheet heading, record field]
var V6_FIELDS = {
  fuel: [['Asset ID', 'assetId'], ['Reading Lower Than Last', 'readingLower'], ['Service Warning', 'serviceWarning']]
};
// Version 7: the active ingredient and chemical group of each spray product (joined with '; ' like Products)
var V7_FIELDS = {
  spray: [['Active Ingredients', 'activeIngredient'], ['Chemical Groups', 'chemGroup']]
};
// Version 9: was the diesel Opening Total the last Closing Total? (see the Version 9 notes)
var V9_FIELDS = {
  fuel: [['Opening Check', 'openingCheck']]
};
// Diesel trailer: which machine(s) the diesel is going to, the litres and meter reading of each, and whether the split adds up.
var V9B_FIELDS = {
  fuel: [['Diesel Trailer', 'dieselTrailer'], ['Destination Machine', 'destinationMachine'], ['Destination Asset ID', 'destinationAssetId'], ['Machine Meter', 'machineMeter'],
         ['Destination Machines', 'destinationMachines'], ['Litres Split Check', 'litresSplitCheck']]
};

// ---- Version 7: spray product list (Chemicals tab) ----
// One row per product. Rate and WHP cells left blank mean "check the label": the phone then asks the
// worker to type that value. WHP Days applies to both crops; the Avocado / Macadamia columns override it.
var CHEMICALS_SHEET = 'Chemicals';
var CHEMICALS_HEADERS = ['Product', 'Active Ingredient', 'Group', 'Spray Type', 'Main Targets', 'Rate Min', 'Rate Max',
  'Rate Unit', 'Rate Note', 'WHP Days (all crops)', 'WHP Avocado (days)', 'WHP Macadamia (days)', 'WHP Note', 'Active'];
var CHEMICAL_KEYS = {
  'Product': 'product', 'Active Ingredient': 'active', 'Group': 'group', 'Spray Type': 'type', 'Main Targets': 'targets',
  'Rate Min': 'rateMin', 'Rate Max': 'rateMax', 'Rate Unit': 'rateUnit', 'Rate Note': 'rateNote',
  'WHP Days (all crops)': 'whpAll', 'WHP Avocado (days)': 'whpAvo', 'WHP Macadamia (days)': 'whpMac', 'WHP Note': 'whpNote',
  'Active': 'activeFlag'
};
// From the owner's chemical table (Dec 2026). Keep in step with FALLBACK_CHEMICALS in index.html
// (tests/chemicals.test.js checks they match).
var SEED_CHEMICALS = [
  {"product": "Nordox", "active": "Cuprous oxide", "group": "M1", "type": "Fungicide", "targets": ["Anthracnose", "Husk spot"], "rateMin": 105, "rateMax": 130, "rateUnit": "g/100 L", "rateNote": "", "whpAll": 1, "whpAvo": null, "whpMac": null, "whpNote": ""},
  {"product": "Copper hydroxide", "active": "Copper hydroxide", "group": "M1", "type": "Fungicide", "targets": ["Anthracnose", "Husk spot"], "rateMin": 105, "rateMax": 130, "rateUnit": "g/100 L", "rateNote": "", "whpAll": 1, "whpAvo": null, "whpMac": null, "whpNote": ""},
  {"product": "Agri-fos 600", "active": "Phosphorous acid", "group": "P07", "type": "Fungicide", "targets": ["Phytophthora"], "rateMin": null, "rateMax": null, "rateUnit": "", "rateNote": "", "whpAll": 0, "whpAvo": null, "whpMac": null, "whpNote": "Nil (usually)"},
  {"product": "Phosic", "active": "Phosphorous acid", "group": "P07", "type": "Fungicide", "targets": ["Phytophthora"], "rateMin": null, "rateMax": null, "rateUnit": "", "rateNote": "", "whpAll": 0, "whpAvo": null, "whpMac": null, "whpNote": "Nil (usually)"},
  {"product": "Tipster", "active": "Acetamiprid", "group": "4A", "type": "Insecticide", "targets": ["Spotting bugs", "Thrips", "Scales"], "rateMin": null, "rateMax": null, "rateUnit": "", "rateNote": "", "whpAll": null, "whpAvo": null, "whpMac": null, "whpNote": ""},
  {"product": "Transform WG", "active": "Sulfoxaflor", "group": "4C", "type": "Insecticide", "targets": ["Spotting bugs", "Thrips"], "rateMin": 20, "rateMax": 40, "rateUnit": "g/100 L", "rateNote": "", "whpAll": null, "whpAvo": null, "whpMac": null, "whpNote": ""},
  {"product": "Trivor", "active": "Acetamiprid + pyriproxyfen", "group": "4A + 7C", "type": "Insecticide", "targets": ["Spotting bugs", "Scales"], "rateMin": 20, "rateMax": 40, "rateUnit": "mL/100 L", "rateNote": "", "whpAll": null, "whpAvo": 28, "whpMac": 14, "whpNote": ""},
  {"product": "Cyborg Plus", "active": "Beta-cyfluthrin + PBO", "group": "3A", "type": "Insecticide", "targets": ["Spotting bugs", "Nut borer"], "rateMin": 6.25, "rateMax": 12.5, "rateUnit": "mL/100 L", "rateNote": "", "whpAll": 7, "whpAvo": null, "whpMac": null, "whpNote": ""},
  {"product": "Bulldock 25 EC", "active": "Beta-cyfluthrin", "group": "3A", "type": "Insecticide", "targets": ["Spotting bugs", "Nut borer"], "rateMin": 25, "rateMax": 50, "rateUnit": "mL/100 L", "rateNote": "", "whpAll": 7, "whpAvo": null, "whpMac": null, "whpNote": ""},
  {"product": "Caribou", "active": "Methoxyfenozide", "group": "18", "type": "Insecticide", "targets": ["Nut borer", "Caterpillars", "Leafroller"], "rateMin": 25, "rateMax": 40, "rateUnit": "mL/100 L", "rateNote": "", "whpAll": null, "whpAvo": 14, "whpMac": 28, "whpNote": ""},
  {"product": "Vayego", "active": "Tetraniliprole", "group": "28", "type": "Insecticide", "targets": ["Seed weevil", "Spotting bugs"], "rateMin": null, "rateMax": null, "rateUnit": "", "rateNote": "", "whpAll": null, "whpAvo": null, "whpMac": null, "whpNote": ""},
  {"product": "Vertento", "active": "Plinazolin (isocycloseram)", "group": "30", "type": "Insecticide", "targets": ["Seed weevil", "Spotting bugs"], "rateMin": null, "rateMax": null, "rateUnit": "", "rateNote": "", "whpAll": null, "whpAvo": null, "whpMac": null, "whpNote": ""},
  {"product": "Acephate", "active": "Acephate", "group": "1B", "type": "Insecticide", "targets": ["Spotting bugs", "Thrips", "Caterpillars"], "rateMin": null, "rateMax": null, "rateUnit": "", "rateNote": "", "whpAll": null, "whpAvo": null, "whpMac": null, "whpNote": ""},
  {"product": "Glyphosate (450 g/L)", "active": "Glyphosate", "group": "9", "type": "Herbicide", "targets": ["Under-tree weeds"], "rateMin": 1.6, "rateMax": 2.4, "rateUnit": "L/ha", "rateNote": "(annuals)", "whpAll": 0, "whpAvo": null, "whpMac": null, "whpNote": "Nil (directed spray)"},
  {"product": "Glufosinate (Basta / Gamma)", "active": "Glufosinate-ammonium", "group": "10", "type": "Herbicide", "targets": ["Under-tree weeds"], "rateMin": 1, "rateMax": 5, "rateUnit": "L/ha", "rateNote": "", "whpAll": 0, "whpAvo": null, "whpMac": null, "whpNote": "Nil (usually)"}
];

function ensureChemicalsSheet(ss) {
  ss = ss || SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ensureHeadedSheet(ss, CHEMICALS_SHEET, CHEMICALS_HEADERS);
  if (sheet.getLastRow() < 2) {
    try { sheet.getRange('C:C').setNumberFormat('@'); } catch (err) {}
    SEED_CHEMICALS.forEach(function (c) {
      sheet.appendRow([c.product, c.active, c.group, c.type, c.targets.join(', '),
        c.rateMin === null ? '' : c.rateMin, c.rateMax === null ? '' : c.rateMax, c.rateUnit, c.rateNote,
        c.whpAll === null ? '' : c.whpAll, c.whpAvo === null ? '' : c.whpAvo, c.whpMac === null ? '' : c.whpMac, c.whpNote, 'yes']);
    });
  }
  return sheet;
}

function chemNumber(v) {
  var s = String(v === null || v === undefined ? '' : v).trim().replace(',', '.');
  if (s === '' || isNaN(Number(s))) return null;
  return Number(s);
}

function chemSprayType(v) {
  var s = String(v || '').trim().toLowerCase();
  if (s.indexOf('insect') === 0) return 'Insecticide';
  if (s.indexOf('fung') === 0) return 'Fungicide';
  if (s.indexOf('herb') === 0) return 'Herbicide';
  return s ? 'Other' : '';
}

/** Active products for the phones. Blank Active counts as active; no / n / false / 0 / inactive hides a row. */
function readChemicals(ss) {
  var table = readTable(ensureChemicalsSheet(ss), CHEMICAL_KEYS);
  var seen = {};
  var out = [];
  table.rows.forEach(function (r) {
    var name = String(r.product || '').trim();
    if (!name || seen[name.toLowerCase()]) return;
    var flag = String(r.activeFlag === undefined ? '' : r.activeFlag).trim().toLowerCase();
    if (['no', 'n', 'false', '0', 'inactive'].indexOf(flag) !== -1) return;
    seen[name.toLowerCase()] = true;
    out.push({
      product: name, active: String(r.active || '').trim(), group: String(r.group === undefined ? '' : r.group).trim(),
      type: chemSprayType(r.type),
      targets: String(r.targets || '').split(/[,;]/).map(function (t) { return t.trim(); }).filter(String),
      rateMin: chemNumber(r.rateMin), rateMax: chemNumber(r.rateMax), rateUnit: String(r.rateUnit || '').trim(),
      rateNote: String(r.rateNote || '').trim(),
      whpAll: chemNumber(r.whpAll), whpAvo: chemNumber(r.whpAvo), whpMac: chemNumber(r.whpMac),
      whpNote: String(r.whpNote || '').trim()
    });
  });
  return out;
}

/** Creates a tab with its headings when it is missing; adds missing headings at the end. Never reorders. */
function ensureHeadedSheet(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
    return sheet;
  }
  var have = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0].map(function (h) { return String(h).trim(); });
  var missing = headers.filter(function (h) { return have.indexOf(h) === -1; });
  if (missing.length) {
    sheet.getRange(1, have.length + 1, 1, missing.length).setValues([missing]);
    sheet.getRange(1, have.length + 1, 1, missing.length).setFontWeight('bold');
  }
  return sheet;
}

function ensureAssetsSheet(ss) { return ensureHeadedSheet(ss || SpreadsheetApp.getActiveSpreadsheet(), ASSETS_SHEET, ASSETS_HEADERS); }
function ensureScheduleSheet(ss) { return ensureHeadedSheet(ss || SpreadsheetApp.getActiveSpreadsheet(), SCHEDULE_SHEET, SCHEDULE_HEADERS); }
function ensureServiceSettingsSheet(ss) {
  ss = ss || SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ensureHeadedSheet(ss, SERVICE_SETTINGS_SHEET, SERVICE_SETTINGS_HEADERS);
  if (sheet.getLastRow() < 2) SERVICE_SETTINGS_ROWS.forEach(function (r) { sheet.appendRow(r); });
  return sheet;
}

/** Run once from the editor (or the Kinagin menu) to create the three servicing tabs. Safe to repeat. */
function setupServicingTabs() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureAssetsSheet(ss);
  ensureScheduleSheet(ss);
  ensureServiceSettingsSheet(ss);
  setupReadingsTab(ss);
  recalcServiceSchedule(ss);
}

// Reads a tab into objects keyed by keyMap (matched on the heading text, ignoring case/spaces).
function readTable(sheet, keyMap) {
  var values = sheet.getDataRange().getValues();
  if (!values.length) return { headers: [], rows: [] };
  var headers = values[0].map(function (h) { return String(h).trim(); });
  var lookup = {};
  Object.keys(keyMap).forEach(function (h) { lookup[h.toLowerCase()] = keyMap[h]; });
  var tz = Session.getScriptTimeZone();
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var obj = { _row: i + 1 };
    var any = false;
    headers.forEach(function (h, j) {
      var key = lookup[h.toLowerCase()];
      if (!key) return;
      var v = values[i][j];
      if (v instanceof Date) v = Utilities.formatDate(v, tz, 'yyyy-MM-dd');
      v = v === null || v === undefined ? '' : v;
      if (typeof v === 'string') v = v.trim();
      if (v !== '') any = true;
      obj[key] = v;
    });
    if (any) rows.push(obj);
  }
  return { headers: headers, rows: rows };
}

function yesText(v) { return /^(y|yes|true|1|x)$/i.test(String(v === undefined || v === null ? '' : v).trim()); }

function meterText(v) {
  var s = String(v || '').trim().toLowerCase();
  if (/^(km|kms|odometer|odo)$/.test(s)) return 'km';
  if (/^(h|hr|hrs|hour|hours|engine hours)$/.test(s)) return 'hours';
  return 'none';
}

/** Assets for the phones. Selectable blank = worked out from the register status (Active / Under Repair). */
// Diesel pumps the owner named that are not in the asset register (Dec 2026). They are served to the phones with the
// assets (fuel form, under "Irrigation pumps") and get a Current Readings row in hours.
var EXTRA_FUEL_ASSETS = [
  { id: 'DAM1', name: 'Dam 1 Diesel Pump' },
  { id: 'DAM3', name: 'Dam 3 Diesel Pump' },
  { id: 'DAM6', name: 'Dam 6 Diesel Pump' },
  { id: 'RVP1', name: 'JCB River Pump' }
].map(function (p) {
  return { id: p.id, name: p.name, type: 'Diesel irrigation pump', group: 'Irrigation pumps', make: '', model: p.name, rego: '', serial: '',
    fuelType: 'Diesel', status: 'Active', selectable: 'Y', usesFuel: 'Y', meter: 'hours', trackService: 'Y', notes: '', extra: true };
});

function readAssets(ss) {
  var table = readTable(ensureAssetsSheet(ss), ASSET_KEYS);
  var list = table.rows.filter(function (a) { return String(a.id || '') !== ''; }).map(function (a) {
    var status = String(a.status || '');
    var sel = String(a.selectable || '').trim();
    var st = status.trim().toLowerCase();
    return {
      id: String(a.id), name: String(a.name || a.model || a.id), type: String(a.type || ''), group: String(a.group || a.type || 'Other'),
      make: String(a.make || ''), model: String(a.model || ''), rego: String(a.rego || ''), serial: String(a.serial || ''),
      fuelType: String(a.fuelType || ''), status: status,
      selectable: sel ? (yesText(sel) ? 'Y' : 'N') : ((st === '' || st === 'active' || st === 'under repair') ? 'Y' : 'N'),
      usesFuel: yesText(a.usesFuel) ? 'Y' : 'N', meter: meterText(a.meter), trackService: yesText(a.trackService) ? 'Y' : 'N',
      notes: String(a.notes || '')
    };
  });
  var have = {};
  list.forEach(function (a) { have[a.id.toLowerCase()] = true; });
  EXTRA_FUEL_ASSETS.forEach(function (p) { if (!have[p.id.toLowerCase()]) list.push(p); });
  return list;
}

function readServiceSettings(ss) {
  var sheet = ensureServiceSettingsSheet(ss);
  var values = sheet.getDataRange().getValues();
  var raw = {};
  values.slice(1).forEach(function (r) {
    var label = String(r[0] || '').toLowerCase();
    if (label.indexOf('day') !== -1) raw.soonDays = r[1];
    else if (label.indexOf('km') !== -1) raw.soonKm = r[1];
    else if (label.indexOf('hour') !== -1) raw.soonHours = r[1];
  });
  return svcSettings(raw);
}

function todayYmd() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

function scheduleCalcValues(row, settings, today) {
  var r = svcCompute(row, settings, today);
  var blank = function (v) { return v === null || v === undefined ? '' : v; };
  return {
    'Next Due Date': r.nextDate, 'Next Due km': blank(r.nextKm), 'Next Due Hours': blank(r.nextHours),
    'Days Left': blank(r.daysLeft), 'km Left': blank(r.kmLeft), 'Hours Left': blank(r.hoursLeft),
    'Status': r.status, 'Due Reason': r.reason
  };
}

/** Schedule rows for the phones and the report, with next due / left / status worked out. */
function readSchedule(ss) {
  var settings = readServiceSettings(ss);
  var today = todayYmd();
  var table = readTable(ensureScheduleSheet(ss), SCHEDULE_KEYS);
  var eff = readingsMap(ss);
  return table.rows.filter(function (r) { return String(r.assetId || '') !== ''; }).map(function (r) {
    var out = {};
    ['assetId', 'assetName', 'serviceType', 'intervalDays', 'intervalKm', 'intervalHours', 'lastDate', 'lastKm', 'lastHours',
      'currentKm', 'currentHours', 'readingDate', 'readingSource', 'notes'].forEach(function (k) { out[k] = r[k] === undefined ? '' : r[k]; });
    out.assetId = String(out.assetId);
    overlayReading(out, eff[out.assetId.toLowerCase()]);
    out.lastDate = svcYmd(out.lastDate);
    out.readingDate = svcYmd(out.readingDate);
    var c = svcCompute(out, settings, today);
    out.nextDate = c.nextDate; out.nextKm = c.nextKm; out.nextHours = c.nextHours;
    out.daysLeft = c.daysLeft; out.kmLeft = c.kmLeft; out.hoursLeft = c.hoursLeft;
    out.status = c.status; out.reason = c.reason;
    return out;
  });
}

/**
 * Rewrites the worked-out columns (Next Due ... Due Reason) of the Service Schedule tab, and fills
 * Current km / Current Hours / Reading Date / Reading Source from the Current Readings tab.
 */
function recalcServiceSchedule(ss) {
  ss = ss || SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ensureScheduleSheet(ss);
  var settings = readServiceSettings(ss);
  var today = todayYmd();
  var table = readTable(sheet, SCHEDULE_KEYS);
  var last = sheet.getLastRow();
  if (last < 2) return 0;
  var eff = readingsMap(ss);
  var calc = {};
  var fromReadings = {};
  table.rows.forEach(function (r) {
    var e = eff[String(r.assetId || '').toLowerCase()];
    if (e && overlayReading(r, e)) fromReadings[r._row] = { currentKm: r.currentKm, currentHours: r.currentHours, readingDate: r.readingDate, readingSource: r.readingSource };
    calc[r._row] = scheduleCalcValues(r, settings, today);
  });
  [['Current km', 'currentKm'], ['Current Hours', 'currentHours'], ['Reading Date', 'readingDate'], ['Reading Source', 'readingSource']].forEach(function (pair) {
    var col = table.headers.indexOf(pair[0]);
    if (col === -1) return;
    var existing = sheet.getRange(2, col + 1, last - 1, 1).getValues();
    var vals = [], changed = false;
    for (var row = 2; row <= last; row++) {
      var v = existing[row - 2][0];
      if (fromReadings[row] && fromReadings[row][pair[1]] !== undefined && fromReadings[row][pair[1]] !== v) { v = fromReadings[row][pair[1]]; changed = true; }
      vals.push([v]);
    }
    if (changed) sheet.getRange(2, col + 1, vals.length, 1).setValues(vals);
  });
  SCHEDULE_CALC.forEach(function (h) {
    var col = table.headers.indexOf(h);
    if (col === -1) return;
    var vals = [];
    for (var row = 2; row <= last; row++) vals.push([calc[row] ? calc[row][h] : '']);
    sheet.getRange(2, col + 1, vals.length, 1).setValues(vals);
  });
  return table.rows.length;
}

function assetIdForName(ss, name) {
  var key = String(name || '').trim().toLowerCase();
  if (!key) return '';
  var match = '';
  try {
    readAssets(ss).forEach(function (a) { if (!match && a.name.trim().toLowerCase() === key) match = a.id; });
  } catch (e) {}
  return match || LEGACY_FUEL_NAMES[key] || '';
}

function setCell(sheet, row, headers, heading, value) {
  var col = headers.indexOf(heading);
  if (col === -1) return;
  sheet.getRange(row, col + 1, 1, 1).setValues([[value]]);
}

/**
 * After a fuel or service record: newer km / hours go into Current km / Current Hours of every
 * schedule row for that asset (a lower reading is never written over a higher one). A service
 * record also becomes the Last Service of its schedule row (a new row is added for a new service type).
 */
function updateScheduleFromRecord(ss, type, data) {
  var assetId = String(data.assetId || '').trim();
  if (!assetId || (type !== 'fuel' && type !== 'service')) return { updated: 0 };
  var sheet = ensureScheduleSheet(ss);
  var table = readTable(sheet, SCHEDULE_KEYS);
  var headers = table.headers;
  var km = svcNum(data.odometer), hours = svcNum(data.engineHours);
  var date = svcYmd(data.date) || todayYmd();
  var idKey = assetId.toLowerCase();
  var mine = table.rows.filter(function (r) { return String(r.assetId || '').toLowerCase() === idKey; });
  var serviceType = String(data.serviceType || '').trim() || 'General service';
  // Version 15: a 'Fault repair' only fixes faults; it never resets a scheduled service or adds a schedule row.
  var faultRepairOnly = type === 'service' && isFaultRepair(serviceType);
  var assetName = String(data.assetName || data.equipment || '');

  // Version 8: the reading goes to the Current Readings tab; recalcServiceSchedule copies the result across.
  var readingResult = applyFormReading(ss, assetId, km, hours, date, String(data.operator || data.doneBy || data.completedBy || ''));

  var wantRow = faultRepairOnly ? false : (type === 'service'
    ? !mine.some(function (r) { return String(r.serviceType || '').trim().toLowerCase() === serviceType.toLowerCase(); })
    : !mine.length && readAssets(ss).some(function (a) { return a.id.toLowerCase() === idKey && a.trackService === 'Y'; }));
  if (wantRow) {
    var fresh = headers.map(function (h) {
      if (h === 'Asset ID') return assetId;
      if (h === 'Asset Name') return assetName;
      if (h === 'Service Type') return type === 'service' ? serviceType : 'General service';
      if (h === 'Notes') return 'Added by the app ' + date;
      return '';
    });
    sheet.appendRow(fresh);
    table = readTable(sheet, SCHEDULE_KEYS);
    mine = table.rows.filter(function (r) { return String(r.assetId || '').toLowerCase() === idKey; });
  }

  var updated = 0;
  mine.forEach(function (r) {
    var changed = !!(readingResult && readingResult.applied);   // the reading itself went to Current Readings
    if (type === 'service' && !faultRepairOnly && String(r.serviceType || '').trim().toLowerCase() === serviceType.toLowerCase()) {
      var lastNo = svcDayNo(svcYmd(r.lastDate));
      if (lastNo === null || svcDayNo(date) >= lastNo) {
        setCell(sheet, r._row, headers, 'Last Service Date', date);
        setCell(sheet, r._row, headers, 'Last Service km', km !== null ? km : '');
        setCell(sheet, r._row, headers, 'Last Service Hours', hours !== null ? hours : '');
        changed = true;
      }
    }
    if (changed) updated++;
  });
  recalcServiceSchedule(ss);
  var result = { updated: updated, reading: readingResult };
  // Diesel trailer filled into several machines: every other machine's reading goes to Current Readings too.
  if (type === 'fuel' && Array.isArray(data.destinations) && data.destinations.length > 1) {
    result.extra = 0;
    data.destinations.slice(1).forEach(function (d) {
      if (!d || !d.assetId || d.reading === null || d.reading === undefined || d.reading === '') return;
      var sub = { assetId: d.assetId, equipment: d.name, assetName: d.name, date: data.date, operator: data.operator,
        odometer: d.unit === 'km' ? d.reading : '', engineHours: d.unit === 'km' ? '' : d.reading };
      try { updateScheduleFromRecord(ss, 'fuel', sub); result.extra++; } catch (e) {}
    });
  }
  return result;
}

/**
 * Simple trigger. Service Schedule / Service Settings edits recalculate the schedule. A reading typed
 * on Current Readings gets today's date and is worked out. A Current km / Hours typed on the Service
 * Schedule is moved to Current Readings. New or changed Assets rows get a Current Readings row.
 */
function onEdit(e) {
  try {
    var range = e && e.range ? e.range : null;
    var sheet = range ? range.getSheet() : null;
    var name = sheet ? sheet.getName() : '';
    var ss = (e && e.source) || SpreadsheetApp.getActiveSpreadsheet();
    if (name === READINGS_SHEET) {
      readingsEdited(ss, sheet, range);
    } else if (name === SCHEDULE_SHEET) {
      try { scheduleReadingEdited(ss, sheet, range); } catch (err1) {}
      recalcServiceSchedule(ss);
    } else if (name === SERVICE_SETTINGS_SHEET) {
      recalcServiceSchedule(ss);
    } else if (name === ASSETS_SHEET) {
      if (ss.getSheetByName(READINGS_SHEET)) { syncReadingsAssets(ss); recalcReadings(ss); }
    } else if (name === FUEL_STOCK_SHEET || name === FUEL_MOVES_SHEET) {
      recalcFuelStock(ss);
    }
  } catch (err) {}
}

function onOpen() {
  try {
    SpreadsheetApp.getUi().createMenu('Kinagin')
      .addItem('Set up servicing tabs', 'setupServicingTabs')
      .addItem('Recalculate service schedule', 'recalcServiceSchedule')
      .addItem('Set up Current Readings tab', 'setupReadingsMenu')
      .addItem('Rebuild readings from fuel records', 'rebuildReadingsMenu')
      .addItem('Set up Chemicals tab', 'ensureChemicalsSheet')
      .addItem('Set up fuel meter check', 'setupFuelMeterCheck')
      .addItem('Check diesel & petrol openings (all records)', 'backfillOpeningChecks')
      .addItem('Set up fuel stock', 'setupFuelStockMenu')
      .addItem('Update fuel stock', 'recalcFuelStockMenu')
      .addItem('Set up ICA-30 tabs', 'setupIca30Tabs')
      .addToUi();
  } catch (err) {}
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (ss.getSheetByName(READINGS_SHEET)) syncReadingsAssets(ss);
  } catch (err2) {}
}

// ---- Version 8: Current Readings (one row per asset: type a km / hours reading, plus the latest form reading) ----
// Typed columns are yours. 'Form ...' columns are filled in by the script from Diesel & Petrol (and
// Machinery Service) records. 'Current ...' columns are worked out: the newest of typed and form readings.
var READINGS_SHEET = 'Current Readings';
var READINGS_HEADERS = ['Asset ID', 'Name', 'Type', 'Rego', 'Register Status', 'Reads In',
  'Enter km', 'Enter Hours', 'Date of Reading', 'Source / Note', 'Ignore Form Readings Up To',
  'Form km', 'Form km Date', 'Form Hours', 'Form Hours Date', 'Form Entered By', 'Form Check',
  'Current km', 'Current Hours', 'Current Reading Date', 'Current Source', 'Reading Check'];
var READINGS_KEYS = {
  'Asset ID': 'assetId', 'Name': 'name', 'Type': 'type', 'Rego': 'rego', 'Register Status': 'status', 'Reads In': 'meter',
  'Enter km': 'manualKm', 'Enter Hours': 'manualHours', 'Date of Reading': 'manualDate', 'Source / Note': 'note',
  'Ignore Form Readings Up To': 'ignoreUpTo',
  'Form km': 'formKm', 'Form km Date': 'formKmDate', 'Form Hours': 'formHours', 'Form Hours Date': 'formHoursDate',
  'Form Entered By': 'formBy', 'Form Check': 'formCheck',
  'Current km': 'currentKm', 'Current Hours': 'currentHours', 'Current Reading Date': 'currentDate',
  'Current Source': 'currentSource', 'Reading Check': 'readingCheck'
};
var READINGS_INFO = ['Asset ID', 'Name', 'Type', 'Rego', 'Register Status', 'Reads In'];            // copied from Assets
var READINGS_TYPED = ['Enter km', 'Enter Hours', 'Date of Reading', 'Source / Note', 'Ignore Form Readings Up To'];
var READINGS_FORM = ['Form km', 'Form km Date', 'Form Hours', 'Form Hours Date', 'Form Entered By', 'Form Check'];
var READINGS_CALC = ['Current km', 'Current Hours', 'Current Reading Date', 'Current Source', 'Reading Check'];
var READINGS_NOTES = {
  'Enter km': 'TYPE HERE. The odometer reading in km. The date fills in by itself (change it if the reading is older).',
  'Enter Hours': 'TYPE HERE. The engine hour meter reading. The date fills in by itself (change it if the reading is older).',
  'Date of Reading': 'Date of the typed reading. Fills in with today when you type a reading. You can change it.',
  'Source / Note': 'Optional: where the reading came from, e.g. "checked at workshop". Shown as the source.',
  'Ignore Form Readings Up To': 'Optional date. Fuel/service form readings on or before this date are ignored (test entries, or a replaced meter). Then use Kinagin > Rebuild readings from fuel records.',
  'Form km': 'Filled in by the script from the Diesel & Petrol and Machinery Service forms. Do not type here.',
  'Form Check': 'A form reading lower than the current one is ignored and listed here.',
  'Current km': 'Worked out: the newest of what you typed and the form reading. Used by the Service Schedule, the phones and the report.',
  'Reading Check': 'Warnings: a lower reading, or a typed reading that disagrees with a form reading.'
};

function readingsLower(h) { return String(h || '').trim().toLowerCase(); }

function ensureReadingsSheet(ss) {
  ss = ss || SpreadsheetApp.getActiveSpreadsheet();
  var fresh = !ss.getSheetByName(READINGS_SHEET) || ss.getSheetByName(READINGS_SHEET).getLastRow() === 0;
  var sheet = ensureHeadedSheet(ss, READINGS_SHEET, READINGS_HEADERS);
  if (fresh) formatReadingsSheet(sheet);
  return sheet;
}

/** Colours, notes and a frozen name column. Cosmetic only, so a failure never stops anything. */
function formatReadingsSheet(sheet) {
  try {
    sheet.setFrozenRows(1);
    sheet.setFrozenColumns(2);
    var heads = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
    heads.forEach(function (h, i) {
      var cell = sheet.getRange(1, i + 1, 1, 1);
      var colour = READINGS_TYPED.indexOf(h) !== -1 ? '#fff2cc' : (READINGS_CALC.indexOf(h) !== -1 ? '#d9ead3' : '#eeeeee');
      cell.setBackground(colour);
      if (READINGS_NOTES[h]) cell.setNote(READINGS_NOTES[h]);
    });
  } catch (err) {}
}

/** Adds a row for every asset in the Assets tab that has none, and refreshes the copied columns. */
function syncReadingsAssets(ss) {
  ss = ss || SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ensureReadingsSheet(ss);
  var assets = readAssets(ss);
  var table = readTable(sheet, READINGS_KEYS);
  var headers = table.headers;
  var have = {};
  table.rows.forEach(function (r) { if (r.assetId !== undefined && r.assetId !== '') have[String(r.assetId).toLowerCase()] = r; });
  var added = [];
  assets.forEach(function (a) { if (!have[a.id.toLowerCase()]) added.push(a); });
  if (added.length) {
    var start = Math.max(sheet.getLastRow(), 1) + 1;
    var rows = added.map(function (a) {
      return headers.map(function (h) { return h === 'Asset ID' ? a.id : ''; });
    });
    sheet.getRange(start, 1, rows.length, headers.length).setValues(rows);
    table = readTable(sheet, READINGS_KEYS);
  }
  var byId = {};
  assets.forEach(function (a) { byId[a.id.toLowerCase()] = a; });
  var last = sheet.getLastRow();
  if (last >= 2) {
    var spec = { 'Name': 'name', 'Type': 'type', 'Rego': 'rego', 'Register Status': 'status', 'Reads In': 'meter' };
    Object.keys(spec).forEach(function (h) {
      var col = headers.indexOf(h);
      if (col === -1) return;
      var existing = sheet.getRange(2, col + 1, last - 1, 1).getValues();
      var vals = [], changed = false;
      var idCol = headers.indexOf('Asset ID');
      var ids = sheet.getRange(2, idCol + 1, last - 1, 1).getValues();
      for (var i = 0; i < ids.length; i++) {
        var a = byId[String(ids[i][0]).trim().toLowerCase()];
        var v = existing[i][0];
        if (a) {
          var nv = a[spec[h]] === undefined ? '' : a[spec[h]];
          if (h === 'Reads In') nv = a.meter === 'none' ? '' : a.meter;
          if (nv !== v) { v = nv; changed = true; }
        }
        vals.push([v]);
      }
      if (changed) sheet.getRange(2, col + 1, vals.length, 1).setValues(vals);
    });
  }
  return { added: added.length, total: assets.length };
}

function setupReadingsTab(ss) {
  ss = ss || SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ensureReadingsSheet(ss);
  var r = syncReadingsAssets(ss);
  recalcReadings(ss);
  return r;
}

/** Picks the current value of one meter from a typed and a form reading (see the Version 8 notes). */
function readingPick(manualV, manualD, formV, formD, unit) {
  var m = svcNum(manualV), f = svcNum(formV);
  var md = svcYmd(manualD), fd = svcYmd(formD);
  var out = { value: null, date: '', from: '', check: '' };
  if (m === null && f === null) return out;
  if (f === null) { out.value = m; out.date = md; out.from = 'typed'; return out; }
  if (m === null) { out.value = f; out.date = fd; out.from = 'form'; return out; }
  var mn = svcDayNo(md), fn = svcDayNo(fd);
  var typedWins = fn === null || (mn !== null && (mn > fn || (mn === fn && m >= f)));
  if (typedWins) {
    out.value = m; out.date = md; out.from = 'typed';
    if (m < f) out.check = 'Typed ' + svcFmt(m) + ' ' + unit + ' is lower than the form reading ' + svcFmt(f) + ' ' + unit + (fd ? ' (' + svcNiceDate(fd) + ')' : '') + ' - check the meter';
  } else if (f >= m) {
    out.value = f; out.date = fd; out.from = 'form';
    if (mn === fn) out.check = 'Typed ' + svcFmt(m) + ' ' + unit + ' is lower than the form reading ' + svcFmt(f) + ' ' + unit + ' of the same day - kept the higher one. Give the typed reading a later date if the meter was replaced';
  } else {
    out.value = m; out.date = md; out.from = 'typed';
    out.check = 'Form reading ' + svcFmt(f) + ' ' + unit + ' (' + svcNiceDate(fd) + ') is lower than the typed ' + svcFmt(m) + ' ' + unit + ' - kept the higher one. Type a new reading if the meter was replaced';
  }
  return out;
}

/** Current km / hours of one Current Readings row: { km, hours, date, source, check }. */
function readingEffective(r) {
  var k = readingPick(r.manualKm, r.manualDate, r.formKm, r.formKmDate, 'km');
  var h = readingPick(r.manualHours, r.manualDate, r.formHours, r.formHoursDate, 'h');
  var primary = (String(r.meter || '').toLowerCase() === 'hours' ? [h, k] : [k, h]).filter(function (x) { return x.value !== null; })[0];
  var source = '';
  if (primary) {
    var note = String(r.note || '').trim();
    source = primary.from === 'typed' ? (note || 'Typed in sheet') : 'App form' + (String(r.formBy || '').trim() ? ' (' + String(r.formBy).trim() + ')' : '');
  }
  var checks = [];
  [r.formCheck, k.check, h.check].forEach(function (c) { if (c) checks.push(String(c)); });
  return { km: k.value, hours: h.value, date: primary ? primary.date : '', source: source,
    kmDate: k.date, hoursDate: h.date, check: checks.join('; ') };
}

/** Effective readings by lower-case asset id (only assets with a reading). */
function readingsMap(ss) {
  var out = {};
  try {
    var sheet = (ss || SpreadsheetApp.getActiveSpreadsheet()).getSheetByName(READINGS_SHEET);
    if (!sheet || sheet.getLastRow() < 2) return out;
    readTable(sheet, READINGS_KEYS).rows.forEach(function (r) {
      var id = String(r.assetId === undefined ? '' : r.assetId).trim().toLowerCase();
      if (!id) return;
      var e = readingEffective(r);
      if (e.km !== null || e.hours !== null) out[id] = e;
    });
  } catch (err) {}
  return out;
}

/** Lays an effective reading over a schedule row. Returns true when something was set. */
function overlayReading(row, e) {
  if (!e) return false;
  var did = false;
  if (e.km !== null && e.km !== undefined) { row.currentKm = e.km; did = true; }
  if (e.hours !== null && e.hours !== undefined) { row.currentHours = e.hours; did = true; }
  if (did) { row.readingDate = e.date; row.readingSource = e.source; }
  return did;
}

/** For the phones: current reading of every asset that has one. */
function readReadings(ss) {
  var map = readingsMap(ss);
  return Object.keys(map).map(function (id) {
    var e = map[id];
    return { assetId: id, km: e.km, hours: e.hours, date: e.date, source: e.source, check: e.check };
  });
}

/** Writes the Current ... columns (and a date for typed readings that have none). */
function recalcReadings(ss) {
  ss = ss || SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(READINGS_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return 0;
  var table = readTable(sheet, READINGS_KEYS);
  var headers = table.headers;
  var last = sheet.getLastRow();
  var today = todayYmd();
  var dateCol = headers.indexOf('Date of Reading');
  var dateFixes = false;
  var dates = dateCol === -1 ? null : sheet.getRange(2, dateCol + 1, last - 1, 1).getValues();
  table.rows.forEach(function (r) {
    var typed = svcNum(r.manualKm) !== null || svcNum(r.manualHours) !== null;
    if (typed && dates && !svcYmd(r.manualDate)) { dates[r._row - 2][0] = today; r.manualDate = today; dateFixes = true; }
  });
  if (dateFixes) sheet.getRange(2, dateCol + 1, dates.length, 1).setValues(dates);
  var calc = {};
  table.rows.forEach(function (r) { calc[r._row] = readingEffective(r); });
  var colValue = {
    'Current km': function (e) { return e.km === null ? '' : e.km; },
    'Current Hours': function (e) { return e.hours === null ? '' : e.hours; },
    'Current Reading Date': function (e) { return e.date; },
    'Current Source': function (e) { return e.source; },
    'Reading Check': function (e) { return e.check; }
  };
  READINGS_CALC.forEach(function (h) {
    var col = headers.indexOf(h);
    if (col === -1) return;
    var vals = [];
    for (var row = 2; row <= last; row++) vals.push([calc[row] ? colValue[h](calc[row]) : '']);
    sheet.getRange(2, col + 1, vals.length, 1).setValues(vals);
  });
  return table.rows.length;
}

/**
 * A new reading from a form goes into the Form columns of the asset's row unless it is LOWER than the
 * current reading: then it is ignored and listed in Form Check. state = { km, kmDate, hours, hoursDate, by, check }.
 */
function foldFormReading(state, current, km, hours, date, by, ignoreUpTo) {
  var res = { applied: false, lower: false, ignored: false };
  var cut = svcDayNo(svcYmd(ignoreUpTo));
  var no = svcDayNo(date);
  if (cut !== null && no !== null && no <= cut) { res.ignored = true; return res; }
  var lowerMsg = '';
  [['km', km, 'km', current.km], ['hours', hours, 'h', current.hours]].forEach(function (d) {
    if (d[1] === null || d[1] === undefined) return;
    var baseline = d[3];
    if (baseline !== null && baseline !== undefined && d[1] < baseline) {
      res.lower = true;
      lowerMsg = 'Lower reading ignored: ' + svcFmt(d[1]) + ' ' + d[2] + ' on ' + svcNiceDate(date) + (by ? ' (' + by + ')' : '') + ' - current is ' + svcFmt(baseline) + ' ' + d[2];
      return;
    }
    state[d[0]] = d[1];
    state[d[0] + 'Date'] = date;
    state.by = by || state.by;
    res.applied = true;
  });
  if (res.lower) state.check = lowerMsg;
  else if (res.applied) state.check = '';
  return res;
}

function readingsStateOf(r) {
  return { km: svcNum(r.formKm), kmDate: svcYmd(r.formKmDate), hours: svcNum(r.formHours), hoursDate: svcYmd(r.formHoursDate),
    by: String(r.formBy || ''), check: String(r.formCheck || '') };
}

function readingsWriteForm(sheet, headers, rowNo, state) {
  var put = { 'Form km': state.km === null ? '' : state.km, 'Form km Date': state.kmDate || '',
    'Form Hours': state.hours === null ? '' : state.hours, 'Form Hours Date': state.hoursDate || '',
    'Form Entered By': state.by || '', 'Form Check': state.check || '' };
  Object.keys(put).forEach(function (h) { setCell(sheet, rowNo, headers, h, put[h]); });
}

/** After a fuel or service record is saved: update that asset's latest form reading. */
function applyFormReading(ss, assetId, km, hours, date, by) {
  if (!assetId || (km === null && hours === null)) return { applied: false };
  var sheet = ensureReadingsSheet(ss);
  var idKey = String(assetId).trim().toLowerCase();
  var find = function () {
    var t = readTable(sheet, READINGS_KEYS);
    var hit = t.rows.filter(function (r) { return String(r.assetId === undefined ? '' : r.assetId).trim().toLowerCase() === idKey; })[0];
    return { table: t, row: hit };
  };
  var found = find();
  if (!found.row) {
    syncReadingsAssets(ss);
    found = find();
  }
  if (!found.row) return { applied: false, reason: 'asset not in Assets tab' };
  var r = found.row;
  var state = readingsStateOf(r);
  var cur = readingEffective(r);
  var res = foldFormReading(state, cur, km, hours, date, by, r.ignoreUpTo);
  readingsWriteForm(sheet, found.table.headers, r._row, state);
  recalcReadings(ss);
  return res;
}

/** Reads "258 km / 354 h", "1243 km" or a bare number (km or hours by the asset's meter). */
function parseOdoText(text, meter) {
  var s = String(text === undefined || text === null ? '' : text).trim();
  var out = { km: null, hours: null };
  if (!s) return out;
  var num = function (x) { return svcNum(String(x).replace(/,/g, '')); };
  var mk = /(\d[\d,]*\.?\d*)\s*km\b/i.exec(s);
  var mh = /(\d[\d,]*\.?\d*)\s*(?:hours?|hrs?|h)\b/i.exec(s);
  if (mk) out.km = num(mk[1]);
  if (mh) out.hours = num(mh[1]);
  if (!mk && !mh) {
    var n = svcNum(s);
    if (n !== null) { if (meter === 'km') out.km = n; else if (meter === 'hours') out.hours = n; }
  }
  return out;
}

function assetNameLookup(ss) {
  var map = {};
  readAssets(ss).forEach(function (a) { map[a.name.trim().toLowerCase()] = a.id; });
  return map;
}


// Fuel records saved as vehicle "Other" whose Notes name the machine. Owner, Dec 2026: "Buggy 2" = Kubota ATV No 2 = A2,
// "Buggy 3" = Kubota ATV No 3 = A3. "Irrigation" is NOT mapped: it may be any of the dam pumps or the JCB river pump.
var NOTES_ASSET_ALIASES = [
  { re: /\b(?:buggy|bungy)\s*(?:no\.?\s*)?([1-6])\b/i, id: function (m) { return 'A' + m[1]; } }
];

function assetIdFromNotes(notes) {
  var s = String(notes || '');
  for (var i = 0; i < NOTES_ASSET_ALIASES.length; i++) {
    var m = NOTES_ASSET_ALIASES[i].re.exec(s);
    if (m) return NOTES_ASSET_ALIASES[i].id(m);
  }
  return '';
}

/** Fuel / service rows from the Sheet as { tab, order, date, assetId, name, km, hours, text, by, notes }. */
function collectFormRecords(ss) {
  var out = [];
  var names = assetNameLookup(ss);
  var tz = Session.getScriptTimeZone();
  [['Diesel & Petrol', 'fuel'], ['Service Records', 'service']].forEach(function (t) {
    var sheet = ss.getSheetByName(t[0]);
    if (!sheet || sheet.getLastRow() < 2) return;
    var heads = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
    var n = sheet.getLastRow() - 1;
    var col = function (names) {   // one column only (the fuel tab also holds large signature images)
      for (var i = 0; i < names.length; i++) {
        var c = heads.indexOf(names[i]);
        if (c !== -1) return sheet.getRange(2, c + 1, n, 1).getValues().map(function (x) { return x[0]; });
      }
      return null;
    };
    var date = col(['Date']), id = col(['Asset ID']), veh = col(['Vehicle', 'Equipment', 'Asset']), odoText = col(['Hours/Odo']),
      km = col(['Odometer (km)']), hrs = col(['Engine Hours']), by = col(['Filled By', 'Done By']), notes = col(['Notes']),
      dests = t[1] === 'fuel' ? col(['Destination Machines']) : null;
    var get = function (arr, i) { return arr ? arr[i] : ''; };
    for (var i = 0; i < n; i++) {
      var d = get(date, i);
      if (d instanceof Date) d = Utilities.formatDate(d, tz, 'yyyy-MM-dd');
      var name = String(get(veh, i) || '').trim();
      var assetId = String(get(id, i) || '').trim() || names[name.toLowerCase()] || LEGACY_FUEL_NAMES[name.toLowerCase()] || '';
      if (!assetId && /^(other|)$/i.test(name)) assetId = assetIdFromNotes(get(notes, i));
      out.push({ tab: t[0], order: out.length, date: svcYmd(d), assetId: assetId, name: name, km: svcNum(get(km, i)), hours: svcNum(get(hrs, i)),
        text: get(odoText, i), by: String(get(by, i) || '').trim(), notes: String(get(notes, i) || '') });
      // Diesel trailer filled into several machines: the machines after the first live in 'Destination Machines'.
      if (dests) {
        parseDestinationMachines(get(dests, i)).slice(1).forEach(function (x) {
          if (!x.assetId || x.reading === null) return;
          out.push({ tab: t[0], order: out.length, date: svcYmd(d), assetId: x.assetId, name: x.name, km: x.unit === 'km' ? x.reading : null, hours: x.unit === 'km' ? null : x.reading,
            text: '', by: String(get(by, i) || '').trim(), notes: String(get(notes, i) || '') });
        });
      }
    }
  });
  return out;
}

/**
 * Rebuilds the Form columns of Current Readings from every fuel and service record (oldest first), then
 * recalculates. Typed columns are never touched. Rows with 'test' in the notes are skipped.
 */
function rebuildCurrentReadings(ss) {
  ss = ss || SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ensureReadingsSheet(ss);
  syncReadingsAssets(ss);
  var table = readTable(sheet, READINGS_KEYS);
  var headers = table.headers;
  var rows = {};
  var states = {};
  table.rows.forEach(function (r) {
    var id = String(r.assetId === undefined ? '' : r.assetId).trim().toLowerCase();
    if (!id) return;
    rows[id] = r;
    states[id] = { km: null, kmDate: '', hours: null, hoursDate: '', by: '', check: '' };
  });
  var records = collectFormRecords(ss).sort(function (a, b) {
    var da = a.date || '0000', db = b.date || '0000';
    return da < db ? -1 : (da > db ? 1 : a.order - b.order);
  });
  var sum = { records: records.length, withReading: 0, noReading: 0, unmatched: {}, unmatchedCount: 0, skippedTest: 0, ignored: 0, lower: 0, applied: 0, assetsWithFormReading: 0 };
  records.forEach(function (rec) {
    var id = rec.assetId.toLowerCase();
    var row = rows[id];
    var meter = row ? String(row.meter || '').toLowerCase() : '';
    var km = rec.km, hours = rec.hours;
    if (km === null && hours === null) { var p = parseOdoText(rec.text, meter); km = p.km; hours = p.hours; }
    var hasText = String(rec.text === undefined || rec.text === null ? '' : rec.text).trim() !== '';
    if (!row) {
      if (km !== null || hours !== null || hasText) { var key = rec.name || '(no name)'; sum.unmatched[key] = (sum.unmatched[key] || 0) + 1; sum.unmatchedCount++; }
      else sum.noReading++;
      return;
    }
    if (km === null && hours === null) { sum.noReading++; return; }
    sum.withReading++;
    if (/\btest\b/i.test(rec.notes)) { sum.skippedTest++; return; }
    var st = states[id];
    var cur = readingEffective({ manualKm: row.manualKm, manualHours: row.manualHours, manualDate: row.manualDate, note: row.note, meter: row.meter,
      formKm: st.km, formKmDate: st.kmDate, formHours: st.hours, formHoursDate: st.hoursDate, formBy: st.by, formCheck: '' });
    var res = foldFormReading(st, cur, km, hours, rec.date || todayYmd(), rec.by, row.ignoreUpTo);
    if (res.ignored) sum.ignored++;
    if (res.lower) sum.lower++;
    if (res.applied) sum.applied++;
  });
  Object.keys(rows).forEach(function (id) {
    readingsWriteForm(sheet, headers, rows[id]._row, states[id]);
    if (states[id].km !== null || states[id].hours !== null) sum.assetsWithFormReading++;
  });
  recalcReadings(ss);
  recalcServiceSchedule(ss);
  return sum;
}

/** A reading typed into the Service Schedule's Current km / Hours moves to Current Readings. */
function scheduleReadingEdited(ss, sheet, range) {
  if (range.getNumRows() !== 1 || range.getNumColumns() !== 1) return;
  var head = String(sheet.getRange(1, range.getColumn(), 1, 1).getValues()[0][0]).trim();
  if ((head !== 'Current km' && head !== 'Current Hours') || range.getRow() < 2) return;
  var value = svcNum(range.getValue());
  if (value === null) return;
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
  var assetId = String(sheet.getRange(range.getRow(), headers.indexOf('Asset ID') + 1, 1, 1).getValue()).trim();
  if (!assetId) return;
  var rs = ensureReadingsSheet(ss);
  syncReadingsAssets(ss);
  var t = readTable(rs, READINGS_KEYS);
  var hit = t.rows.filter(function (r) { return String(r.assetId === undefined ? '' : r.assetId).trim().toLowerCase() === assetId.toLowerCase(); })[0];
  if (!hit) return;
  setCell(rs, hit._row, t.headers, head === 'Current km' ? 'Enter km' : 'Enter Hours', value);
  setCell(rs, hit._row, t.headers, 'Date of Reading', todayYmd());
  setCell(rs, hit._row, t.headers, 'Source / Note', 'Typed on Service Schedule');
  recalcReadings(ss);
}

/** A reading typed on Current Readings gets today's date; then everything is recalculated. */
function readingsEdited(ss, sheet, range) {
  if (range.getRow() < 2 && range.getLastRow() < 2) return;
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
  var c0 = range.getColumn(), c1 = range.getLastColumn();
  var inRange = function (h) { var c = headers.indexOf(h) + 1; return c > 0 && c >= c0 && c <= c1; };
  if ((inRange('Enter km') || inRange('Enter Hours')) && !inRange('Date of Reading')) {
    var dateCol = headers.indexOf('Date of Reading') + 1;
    var today = todayYmd();
    for (var row = Math.max(range.getRow(), 2); row <= range.getLastRow(); row++) {
      var hasValue = ['Enter km', 'Enter Hours'].some(function (h) {
        var c = headers.indexOf(h) + 1;
        return c >= c0 && c <= c1 && String(sheet.getRange(row, c, 1, 1).getValue()).trim() !== '';
      });
      if (hasValue && dateCol > 0) sheet.getRange(row, dateCol, 1, 1).setValue(today);
    }
  }
  recalcReadings(ss);
  recalcServiceSchedule(ss);
}

function showMessage(text) {
  try { SpreadsheetApp.getUi().alert(text); } catch (err) {}
}

function setupReadingsMenu() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var r = setupReadingsTab(ss);
  recalcServiceSchedule(ss);
  showMessage('Current Readings: ' + r.total + ' assets listed (' + r.added + ' new). Type km or hours in the yellow columns.');
}

function rebuildReadingsMenu() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var s = rebuildCurrentReadings(ss);
  var names = Object.keys(s.unmatched).map(function (n) { return n + ' (' + s.unmatched[n] + ')'; }).join(', ');
  showMessage('Read ' + s.records + ' fuel/service records. ' + s.withReading + ' had a km or hours reading; ' + s.assetsWithFormReading + ' assets now have a form reading. ' +
    s.lower + ' lower reading(s) were ignored and flagged. ' + s.unmatchedCount + ' reading(s) could not be matched to an asset' + (names ? ': ' + names : '') + '.');
}

// Same code as service-due.js (the app and report use that copy). Keep both identical.
// ==== SERVICE-DUE SHARED START ====
// Whichever comes first (days, km or hours) sets the status. Blank intervals = not tracked yet.
var SERVICE_DEFAULTS = { soonDays: 14, soonKm: 250, soonHours: 25 };
var SERVICE_STATUS_ORDER = { 'Overdue': 0, 'Due soon': 1, 'Needs reading': 2, 'OK': 3, 'No interval': 4 };

function svcPad(n) { return ('0' + n).slice(-2); }

function svcNum(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  var s = String(v).replace(/[,\s]/g, '').replace(/(km|hrs|hr|h)$/i, '');
  if (s === '') return null;
  var n = Number(s);
  return isFinite(n) ? n : null;
}

function svcYmd(v) {
  if (v === null || v === undefined || v === '') return '';
  if (Object.prototype.toString.call(v) === '[object Date]') {
    if (isNaN(v.getTime())) return '';
    return v.getFullYear() + '-' + svcPad(v.getMonth() + 1) + '-' + svcPad(v.getDate());
  }
  var s = String(v).trim();
  var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return m[1] + '-' + svcPad(m[2]) + '-' + svcPad(m[3]);
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s); // d/m/yyyy, as typed in Australia
  if (m) return m[3] + '-' + svcPad(m[2]) + '-' + svcPad(m[1]);
  return '';
}

function svcDayNo(ymd) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '');
  if (!m) return null;
  return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000);
}

function svcAddDays(ymd, days) {
  var n = svcDayNo(ymd);
  if (n === null) return '';
  var d = new Date((n + Math.round(days)) * 86400000);
  return d.getUTCFullYear() + '-' + svcPad(d.getUTCMonth() + 1) + '-' + svcPad(d.getUTCDate());
}

function svcNiceDate(ymd) {
  var n = svcDayNo(ymd);
  if (n === null) return ymd || '';
  var d = new Date(n * 86400000);
  var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return d.getUTCDate() + ' ' + months[d.getUTCMonth()] + ' ' + d.getUTCFullYear();
}

function svcFmt(n) {
  var r = Math.round(Math.abs(n) * 10) / 10;
  var parts = String(r).split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return parts.join('.');
}

function svcSettings(raw) {
  raw = raw || {};
  var out = {};
  ['soonDays', 'soonKm', 'soonHours'].forEach(function (k) {
    var n = svcNum(raw[k]);
    out[k] = n !== null && n >= 0 ? n : SERVICE_DEFAULTS[k];
  });
  return out;
}

function svcItem(dim, left, soon, next) {
  var state = left < 0 ? 'overdue' : (left <= soon ? 'soon' : 'ok');
  var text;
  if (dim === 'days') {
    var dd = Math.abs(left) === 1 ? ' day' : ' days';
    if (left < 0) text = 'overdue by ' + Math.abs(left) + dd + ' (was due ' + svcNiceDate(next) + ')';
    else if (left === 0) text = 'due today';
    else text = 'due in ' + left + dd + ' (' + svcNiceDate(next) + ')';
  } else {
    var unit = dim === 'km' ? ' km' : ' h';
    if (left < 0) text = 'overdue by ' + svcFmt(left) + unit;
    else if (left === 0) text = 'due now (at ' + svcFmt(next) + unit + ')';
    else text = 'due in ' + svcFmt(left) + unit;
  }
  return { dim: dim, left: left, next: next, state: state, text: text, urgency: left / Math.max(soon, 1) };
}

// row: { intervalDays, intervalKm, intervalHours, lastDate, lastKm, lastHours, currentKm, currentHours }
// today: 'yyyy-mm-dd'. Returns next due, what is left, status and a plain-words reason.
function svcCompute(row, settings, today) {
  var s = svcSettings(settings);
  var out = { nextDate: '', nextKm: null, nextHours: null, daysLeft: null, kmLeft: null, hoursLeft: null, status: 'No interval', reason: '', items: [] };
  var iDays = svcNum(row.intervalDays), iKm = svcNum(row.intervalKm), iHours = svcNum(row.intervalHours);
  var tracked = false;
  var missing = [];
  if (iDays !== null && iDays > 0) {
    tracked = true;
    var last = svcYmd(row.lastDate);
    if (last) {
      out.nextDate = svcAddDays(last, iDays);
      var t = svcDayNo(svcYmd(today));
      if (t !== null) {
        out.daysLeft = svcDayNo(out.nextDate) - t;
        out.items.push(svcItem('days', out.daysLeft, s.soonDays, out.nextDate));
      }
    } else missing.push('last service date');
  }
  [['km', iKm, 'lastKm', 'currentKm', 'nextKm', 'kmLeft', s.soonKm, 'km'],
   ['hours', iHours, 'lastHours', 'currentHours', 'nextHours', 'hoursLeft', s.soonHours, 'hours']].forEach(function (d) {
    if (d[1] === null || d[1] <= 0) return;
    tracked = true;
    var lastVal = svcNum(row[d[2]]);
    if (lastVal === null) { missing.push('last service ' + d[7]); return; }
    out[d[4]] = Math.round((lastVal + d[1]) * 10) / 10;
    var cur = svcNum(row[d[3]]);
    if (cur === null) { missing.push('current ' + d[7]); return; }
    out[d[5]] = Math.round((out[d[4]] - cur) * 10) / 10;
    out.items.push(svcItem(d[0], out[d[5]], d[6], out[d[4]]));
  });
  if (!tracked) return out;
  if (!out.items.length) {
    out.status = 'Needs reading';
    out.reason = 'Enter the ' + missing.join(' and ');
    return out;
  }
  out.items.sort(function (a, b) { return a.urgency - b.urgency; });
  var worst = out.items.some(function (i) { return i.state === 'overdue'; }) ? 'Overdue'
    : (out.items.some(function (i) { return i.state === 'soon'; }) ? 'Due soon' : 'OK');
  out.status = worst;
  var flagged = out.items.filter(function (i) { return i.state !== 'ok'; });
  out.reason = (flagged.length ? flagged : [out.items[0]]).map(function (i) { return i.text; }).join('; ');
  return out;
}

function svcMessage(row, result) {
  var who = String(row.assetName || row.assetId || '').trim();
  if (row.assetId && who !== String(row.assetId)) who += ' (' + row.assetId + ')';
  return who + ': ' + (row.serviceType || 'Service') + ' ' + result.reason;
}
// ==== SERVICE-DUE SHARED END ====

// ==== Version 9: diesel opening meter + number-only readings ====

var FUEL_SHEET_NAME = 'Diesel & Petrol';
var OPENING_CHECK_HEADING = 'Opening Check';
var SPLIT_CHECK_HEADING = 'Litres Split Check';
// "Filled from" values that go through the diesel pump (bowser) meter: the farm bowser itself, and filling the diesel trailer from it.
var TRAILER_FILL_SOURCE = 'Diesel trailer – fill the trailer from the bowser';
function bowserMeterSource(from) {
  var f = String(from || '').trim();
  return f === 'Farm bowser' || f === TRAILER_FILL_SOURCE;
}
/** One destination line as text: "T6 Kubota M7040 – 120 L – 3420 h" (or "– 3420 km" / "– No meter installed"). */
function destinationText(d) {
  var reading = d.reading === null || d.reading === undefined || d.reading === '' ? 'No meter installed' : d.reading + (d.unit === 'km' ? ' km' : ' h');
  return (d.assetId ? d.assetId + ' ' : '') + d.name + ' \u2013 ' + d.litres + ' L \u2013 ' + reading;
}

/** The Destination Machines text back into lines: [{ assetId, name, litres, reading, unit }]. Unreadable parts are skipped. */
function parseDestinationMachines(text) {
  var out = [];
  String(text === undefined || text === null ? '' : text).split(';').forEach(function (part) {
    var m = /^\s*(?:(\S+)\s+)?(.*?)\s+[\u2013-]\s+([\d,]*\.?\d+)\s*L\s+[\u2013-]\s+(?:([\d,]*\.?\d+)\s*(km|h)|No meter installed)\s*$/i.exec(part);
    if (!m) return;
    out.push({ assetId: m[1] || '', name: m[2], litres: svcNum(String(m[3]).replace(/,/g, '')),
      reading: m[4] ? svcNum(String(m[4]).replace(/,/g, '')) : null, unit: /^km$/i.test(m[5] || '') ? 'km' : 'h' });
  });
  return out;
}

/**
 * Diesel-trailer fill to several machines: tidies data.destinations (numbers only), writes the readable
 * 'Destination Machines' text and, if the phone sent none, the 'Litres Split Check'.
 */
function cleanDestinations(type, data) {
  if (type !== 'fuel' || !Array.isArray(data.destinations)) return;
  var out = [];
  data.destinations.forEach(function (d) {
    if (!d || typeof d !== 'object') return;
    var litres = cleanNumberText(d.litres).value, reading = cleanNumberText(d.reading).value;
    out.push({ assetId: String(d.assetId || '').trim(), name: String(d.name || '').trim(), litres: litres === '' ? 0 : litres,
      reading: reading === '' ? null : reading, unit: String(d.unit || '').toLowerCase() === 'km' ? 'km' : 'h', meter: String(d.meter || '') });
  });
  data.destinations = out;
  if (!out.length) return;
  if (!data.destinationMachines) data.destinationMachines = out.map(destinationText).join('; ');
  if (!data.litresSplitCheck && String(data.fillSource || '').trim() === TRAILER_FILL_SOURCE) {
    var sum = 0;
    out.forEach(function (d) { sum += d.litres; });
    sum = Math.round(sum * 10) / 10;
    var fill = svcNum(data.litres);
    if (fill !== null) {
      var diff = Math.round((sum - fill) * 10) / 10;
      data.litresSplitCheck = Math.abs(diff) > 0.5
        ? "Litres split doesn't match fill: machines " + sum + ' L, bowser fill ' + fill + ' L (' + (diff > 0 ? '+' : '') + diff + ' L)'
        : 'Litres split matches fill (' + sum + ' L)';
    }
  }
}
var FUEL_MAX_LITRES = 1500; // keep in step with FUEL_MAX_LITRES in index.html

/**
 * Turns whatever was typed into a plain number: "1,234.5 hrs" -> 1234.5, "123km" -> 123, "abc" -> ''.
 * Returns { value: number|'' , changed: true when letters/extra text had to be thrown away }.
 */
function cleanNumberText(v) {
  if (v === null || v === undefined || v === '') return { value: '', changed: false };
  if (typeof v === 'number') return { value: isFinite(v) ? v : '', changed: !isFinite(v) };
  var raw = String(v).trim();
  if (raw === '') return { value: '', changed: false };
  var m = raw.replace(/[,\s]/g, '').match(/\d+(\.\d+)?/);
  if (!m) return { value: '', changed: true };
  var n = Number(m[0]);
  var plain = /^\d+(\.\d+)?$/.test(raw);
  return { value: n, changed: !plain };
}

/** Odometer, engine hours and the bowser readings are numbers only (fuel and service records). */
function cleanReadingFields(type, data) {
  var fields = type === 'fuel' ? ['odometer', 'engineHours', 'openingTotal', 'closingTotal', 'litres']
    : ((type === 'service' || type === 'prestart') ? ['odometer', 'engineHours'] : (type === 'fuelstock' ? ['litres'] : []));
  var notes = [];
  fields.forEach(function (f) {
    if (data[f] === undefined) return;
    var r = cleanNumberText(data[f]);
    if (r.changed) notes.push(f + ' "' + String(data[f]).slice(0, 30) + '" stored as ' + (r.value === '' ? 'blank' : r.value));
    data[f] = r.value;
  });
  if (notes.length) data.notes = ((data.notes ? data.notes + ' ' : '') + '[Reading cleaned: ' + notes.join('; ') + ']').trim();
  if (type === 'fuel' && (data.odometer !== undefined || data.engineHours !== undefined)) {
    data.hours = [data.odometer !== '' && data.odometer !== undefined ? data.odometer + ' km' : '',
      data.engineHours !== '' && data.engineHours !== undefined ? data.engineHours + ' h' : ''].filter(String).join(' / ');
  }
}

function timeOfStamp(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') return v.getTime();
  var t = Date.parse(String(v || ''));
  return isNaN(t) ? null : t;
}

/** Diesel records taken from the farm bowser, newest first: [{ opening, closing, time, ... }]. Reads only the columns it needs. */
function readDieselBowserRows(sheet, maxRows) { return readMeterRows(sheet, maxRows, 'diesel'); }

/** Pump-meter records of one fuel ('diesel' = the bowser, incl. trailer fills; 'petrol' = the petrol pump), newest first. */
function readMeterRows(sheet, maxRows, fuel) {
  fuel = fuelKey(fuel);
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return { rows: [], headers: [] };
  var headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0].map(function (h) { return String(h); });
  var col = function (name) { return headers.indexOf(name) + 1; };
  var cTs = col('Timestamp'), cDate = col('Date'), cType = col('Fuel Type'), cOpen = col('Opening Total'), cClose = col('Closing Total');
  var cFrom = col('Filled From'), cEquip = col('Vehicle') || col('Equipment'), cBy = col('Filled By'), cNotes = col('Notes');
  if (!cType || !cOpen || !cClose) return { rows: [], headers: headers };
  var first = Math.max(2, lastRow - (maxRows || 400) + 1);
  var n = lastRow - first + 1;
  var read = function (c) {
    if (!c) return null;
    return sheet.getRange(first, c, n, 1).getValues();
  };
  var ts = read(cTs), dt = read(cDate), ty = read(cType), op = read(cOpen), cl = read(cClose), fr = read(cFrom), eq = read(cEquip), by = read(cBy), nt = read(cNotes);
  var out = [];
  for (var i = 0; i < n; i++) {
    if (String(ty[i][0] || '').trim().toLowerCase() !== fuel) continue;
    var from = fr ? String(fr[i][0] || '').trim() : '';
    if (from && (fuel === 'petrol' ? from !== 'Farm bowser' : !bowserMeterSource(from))) continue;
    var closing = svcNum(cl[i][0]), opening = svcNum(op[i][0]);
    if (closing === null) continue;
    if (nt && /\btest\b/i.test(String(nt[i][0] || ''))) continue;
    out.push({
      rowNumber: first + i, index: i, opening: opening, closing: closing,
      time: ts ? timeOfStamp(ts[i][0]) : null,
      date: dt ? svcYmd(dt[i][0]) : '', equipment: eq ? String(eq[i][0] || '') : '', by: by ? String(by[i][0] || '') : '',
      timestamp: ts ? (Object.prototype.toString.call(ts[i][0]) === '[object Date]' ? ts[i][0].toISOString() : String(ts[i][0] || '')) : ''
    });
  }
  // Newest first by the time the phone saved the record (late-synced records land lower in the Sheet); sheet order breaks ties.
  out.sort(function (a, b) {
    var ta = a.time === null ? -1 : a.time, tb = b.time === null ? -1 : b.time;
    if (ta !== tb) return tb - ta;
    return b.index - a.index;
  });
  return { rows: out, headers: headers };
}

/** A closing that fits the record around it: not below its own opening and not more than a tank-full of difference. */
function plausibleDieselRow(r) {
  if (r.opening === null) return true;
  var diff = r.closing - r.opening;
  return diff >= 0 && diff <= FUEL_MAX_LITRES;
}

/**
 * GET ?action=lastmeter: the most recent diesel closing reading.
 * suspect:true = the newest diesel record does not add up (closing below its opening, or a gap over 1500 L), so the
 * phone must not fill it in; lastGood is the newest closing that does add up.
 */
function lastDieselMeter(ss) { return lastMeterFor(ss, 'diesel'); }

/** The newest closing of one fuel's pump meter. With a starting meter reading (Fuel Stock tab) older records are ignored
 *  and, until there is a record after it, the starting reading is the "last closing" (fromStart:true). */
function lastMeterFor(ss, fuel) {
  var start = meterStart(ss, fuel);
  var sheet = ss.getSheetByName(FUEL_SHEET_NAME);
  var rows = sheet ? rowsFromMeterStart(readMeterRows(sheet, 400, fuel).rows, start) : [];
  if (!rows.length) {
    if (start.reading !== null && start.reading !== undefined) {
      return { closing: start.reading, opening: null, date: start.date, time: start.time || '', timestamp: '', equipment: '', by: '', suspect: false, fromStart: true };
    }
    return { closing: null };
  }
  var latest = rows[0];
  var info = { closing: latest.closing, opening: latest.opening, date: latest.date, timestamp: latest.timestamp,
    equipment: latest.equipment, by: latest.by, suspect: !plausibleDieselRow(latest) };
  if (info.suspect) {
    for (var i = 1; i < rows.length; i++) {
      if (plausibleDieselRow(rows[i])) { info.lastGood = rows[i].closing; info.lastGoodDate = rows[i].date; break; }
    }
  }
  return info;
}

function fmtMeter(n) {
  return String(Math.round(n * 10) / 10);
}

/** The wording shared by the phone and the Sheet. last = number|null, suspect = the last record looked wrong. */
function openingCheckText(opening, last, suspect, auto, fromStart) {
  if (suspect) return 'Last closing looked wrong (' + fmtMeter(last) + ') - opening typed by hand';
  if (last === null || last === undefined) return 'No previous closing';
  var what = fromStart ? 'starting meter reading' : 'last closing';
  if (Math.abs(opening - last) <= 0.5) return (auto ? 'Auto from ' : 'Matches ') + what;
  return 'Manually changed (' + what + ' was ' + fmtMeter(last) + ')';
}

/** For a record that arrives without a check (older phone app): compare with the newest closing of the same fuel saved BEFORE it. */
function sheetOpeningCheck(sheet, headers, data) {
  var fuel = String(data.fuelType || '').trim().toLowerCase();
  if (fuel !== 'diesel' && fuel !== 'petrol') return '';
  if (fuel === 'diesel' ? !bowserMeterSource(data.fillSource) : String(data.fillSource || '').trim() !== 'Farm bowser') return '';
  var opening = svcNum(data.openingTotal);
  if (opening === null) return '';
  var start = meterStart(SpreadsheetApp.getActiveSpreadsheet(), fuel);
  var recYmd = svcYmd(data.date);
  if (start.reading !== null && start.date && recYmd && recYmd < start.date) return ''; // before the meter's starting reading (petrol: before the meter was installed)
  var recTime = timeOfStamp(data.timestamp);
  if (start.reading !== null && start.ms !== null && start.ms !== undefined && recTime !== null && recTime < start.ms) return ''; // same day, before the starting time
  var rows = rowsFromMeterStart(readMeterRows(sheet, 400, fuel).rows, start);
  var when = timeOfStamp(data.timestamp);
  var prior = rows.filter(function (r) { return when === null || r.time === null || r.time < when; });
  if (!prior.length) return 'Checked by Sheet: ' + openingCheckText(opening, start.reading, false, false, start.reading !== null);
  var latest = prior[0];
  return 'Checked by Sheet: ' + openingCheckText(opening, latest.closing, !plausibleDieselRow(latest), false);
}

/** Orange background on any Opening Check that is not 'Auto...' or 'Matches...', and on any Litres Split Check that says "doesn't match". Safe to run again. */
function highlightOpeningCheck(sheet) {
  var headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0].map(function (h) { return String(h); });
  var c = headers.indexOf(OPENING_CHECK_HEADING) + 1;
  var c2 = headers.indexOf(SPLIT_CHECK_HEADING) + 1;
  if (!c && !c2) return false;
  var colLetter = function (n) {
    var letter = '';
    for (; n > 0; n = Math.floor((n - 1) / 26)) letter = String.fromCharCode(65 + ((n - 1) % 26)) + letter;
    return letter;
  };
  var kept = (sheet.getConditionalFormatRules() || []).filter(function (r) {
    try {
      var crit = r.getBooleanCondition().getCriteriaValues().join('');
      return crit.indexOf('kinaginopeningcheck') === -1 && crit.indexOf('kinaginsplitcheck') === -1;
    } catch (e) { return true; }
  });
  var rows = Math.max(sheet.getMaxRows() - 1, 1);
  var add = function (col, formula) {
    kept.push(SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied(formula)
      .setBackground('#fcd5a5').setFontColor('#7a3b00').setBold(true)
      .setRanges([sheet.getRange(2, col, rows, 1)])
      .build());
  };
  if (c) {
    var letter = colLetter(c);
    add(c, '=AND(N("kinaginopeningcheck")=0,LEN($' + letter + '2)>0,LEFT($' + letter + '2,4)<>"Auto",LEFT($' + letter + '2,7)<>"Matches",ISERROR(SEARCH("Checked by Sheet: Matches",$' + letter + '2)),ISERROR(SEARCH("Checked by Sheet: Auto",$' + letter + '2)))');
  }
  if (c2) {
    var letter2 = colLetter(c2);
    add(c2, '=AND(N("kinaginsplitcheck")=0,LEN($' + letter2 + '2)>0,ISNUMBER(SEARCH("doesn\'t match",$' + letter2 + '2)))');
  }
  sheet.setConditionalFormatRules(kept);
  return true;
}

/** Menu: make sure the fuel tab has the Opening Check column and the orange highlight. */
function setupFuelMeterCheck() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(FUEL_SHEET_NAME);
  var msg;
  if (!sheet) {
    msg = 'There is no Diesel & Petrol tab yet. It is created by the first fuel record.';
  } else {
    var headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0].map(function (h) { return String(h); });
    if (headers.indexOf(OPENING_CHECK_HEADING) === -1) {
      sheet.getRange(1, headers.length + 1, 1, 1).setValues([[OPENING_CHECK_HEADING]]).setFontWeight('bold');
    }
    if (headers.indexOf(SPLIT_CHECK_HEADING) === -1) {
      sheet.getRange(1, headers.length + (headers.indexOf(OPENING_CHECK_HEADING) === -1 ? 2 : 1), 1, 1).setValues([[SPLIT_CHECK_HEADING]]).setFontWeight('bold');
    }
    highlightOpeningCheck(sheet);
    msg = 'Done. Opening Check is highlighted orange when a diesel opening reading was typed by hand or had no earlier closing. Litres Split Check is orange when a diesel-trailer fill was split in a way that does not match the bowser litres.';
  }
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) {}
  return msg;
}

/** Menu: fill the Opening Check column for diesel bowser rows where it is still blank (oldest first, each against the one before it). */
function backfillOpeningChecks() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(FUEL_SHEET_NAME);
  if (!sheet) return 0;
  setupFuelMeterCheck_quiet(sheet);
  var filled = 0;
  ['diesel', 'petrol'].forEach(function (fuel) {
    var data = readMeterRows(sheet, 5000, fuel);
    var headers = data.headers;
    var cCheck = headers.indexOf(OPENING_CHECK_HEADING) + 1;
    if (!cCheck) return;
    var start = meterStart(ss, fuel);
    var chrono = rowsFromMeterStart(data.rows, start).slice().reverse(); // oldest first
    var checks = sheet.getRange(2, cCheck, Math.max(sheet.getLastRow() - 1, 1), 1).getValues();
    for (var i = 0; i < chrono.length; i++) {
      var r = chrono[i];
      if (String(checks[r.rowNumber - 2][0] || '') !== '' || r.opening === null) continue;
      var prev = i > 0 ? chrono[i - 1] : null;
      var text = prev
        ? 'Checked by Sheet: ' + openingCheckText(r.opening, prev.closing, !plausibleDieselRow(prev), false)
        : 'Checked by Sheet: ' + openingCheckText(r.opening, start.reading, false, false, start.reading !== null);
      sheet.getRange(r.rowNumber, cCheck, 1, 1).setValue(text);
      filled++;
    }
  });
  try { SpreadsheetApp.getUi().alert('Filled the Opening Check for ' + filled + ' diesel / petrol record(s).'); } catch (e) {}
  return filled;
}

function setupFuelMeterCheck_quiet(sheet) {
  var headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0].map(function (h) { return String(h); });
  if (headers.indexOf(OPENING_CHECK_HEADING) === -1) {
    sheet.getRange(1, headers.length + 1, 1, 1).setValues([[OPENING_CHECK_HEADING]]).setFontWeight('bold');
  }
  try { highlightOpeningCheck(sheet); } catch (e) {}
}
// ==== end Version 9 ====

// ==== Version 11: petrol meter + fuel tank stock (Fuel Stock tab, deliveries and dips) ====
var FUEL_STOCK_SHEET = 'Fuel Stock';
var FUEL_MOVES_SHEET = 'Fuel Deliveries & Dips';
var TANK_DIESEL = 'Diesel tank';
var TANK_PETROL = 'Petrol tank';
var TANK_TRAILER = 'Diesel trailer (OM30)';
var DIP_TOLERANCE_L = 20; // a dip within this many litres of the book balance counts as a match
var FUEL_STOCK_HEADERS = ['Tank', 'Fuel', 'Start Date', 'Starting Litres', 'Tank Capacity (L)', 'Low Level Warning (L)', 'Starting Meter Reading',
  'Litres Left', 'Level Check', 'Delivered Since Start (L)', 'Used Since Start (L)', 'Used Last 7 Days (L)', 'Used This Month (L)',
  'Last Delivery', 'Last Dip / Stock-take', 'Updated'];
var FUEL_STOCK_TYPED = ['Start Date', 'Starting Litres', 'Tank Capacity (L)', 'Low Level Warning (L)', 'Starting Meter Reading'];
var FUEL_STOCK_CALC = ['Litres Left', 'Level Check', 'Delivered Since Start (L)', 'Used Since Start (L)', 'Used Last 7 Days (L)', 'Used This Month (L)',
  'Last Delivery', 'Last Dip / Stock-take', 'Updated'];
// Owner, 14 Dec 2026 about 3:20 pm: diesel 8000 L and petrol 350 L in the tanks, the new petrol meter reads 11, the diesel trailer is empty (0 L).
var FUEL_STOCK_SEED = [
  [TANK_DIESEL, 'Diesel', '2026-12-14 15:20', 8000, '', 1000, ''],
  [TANK_PETROL, 'Petrol', '2026-12-14 15:20', 350, '', 50, 11],
  [TANK_TRAILER, 'Diesel', '2026-12-14 15:20', 0, 2000, '', ''] // owner: trailer empty (0 L) at 14/12/2026 15:20
];
var FUEL_STOCK_NOTES = {
  'Start Date': 'TYPE HERE. The date the Starting Litres were measured. Records dated on or after this date count. To start part-way through a day, add the time (e.g. 14/12/2026 15:00): then only records saved after that time count.',
  'Starting Litres': 'TYPE HERE. Litres in the tank on the Start Date. A dip / stock-take on the fuel form also resets the balance.',
  'Tank Capacity (L)': 'Optional. A balance above this is flagged.',
  'Low Level Warning (L)': 'Optional. The tank is flagged LOW at or below this.',
  'Starting Meter Reading': 'Optional. The pump meter reading on the Start Date. The first fill-up after it is filled in from this reading (petrol meter installed 14 Dec 2026 reading 11).',
  'Litres Left': 'Worked out: Starting Litres + deliveries - litres pumped out since the Start Date (a dip resets it). Do not type here.',
  'Used Last 7 Days (L)': 'Litres pumped out of this tank in the last 7 days (today included), from all fuel records.'
};
var FUEL_MOVES_HEADERS = ['Timestamp', 'Date', 'Entry Type', 'Fuel Type', 'Tank', 'Litres', 'Supplier', 'Docket / Invoice', 'How Measured', 'Done By', 'Notes',
  'Book Balance Before (L)', 'Variance (L)', 'Balance After (L)', 'Stock Check'];
// Before the Fuel Stock tab exists (or when its cells are blank). Keep in step with PETROL_METER_START in index.html.
// Owner: the starting figures were read at about 3:20 pm on 14 Dec 2026 (after earlier fill-ups that day), so only records
// saved after 14/12/2026 15:20 (Brisbane) count.
var DEFAULT_METER_START = { diesel: { date: '', time: '', reading: null }, petrol: { date: '2026-12-14', time: '15:20', reading: 11 } };
function meterStartMs(date, time) { return date && time ? Date.parse(date + 'T' + time + ':00+10:00') : null; }

function fuelKey(v) { return /petrol/i.test(String(v || '')) ? 'petrol' : 'diesel'; }
function tankRole(tank, fuel) {
  if (/trailer/i.test(String(tank || ''))) return 'trailer';
  if (/petrol/i.test(String(tank || '')) || fuelKey(fuel) === 'petrol') return 'petrol';
  return 'diesel';
}
function roundL(n) { return n === null || n === undefined ? null : Math.round(n * 10) / 10; }
function fmtL(n) {
  var r = roundL(n);
  var neg = r < 0; r = Math.abs(r);
  var parts = String(r).split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (neg ? '-' : '') + parts.join('.') + ' L';
}

/** Start Date cell -> { ymd, ms }. ms is set only when a time of day was given. */
function stockStart(v) {
  if (v === null || v === undefined || v === '') return { ymd: '', ms: null };
  if (Object.prototype.toString.call(v) === '[object Date]') {
    if (isNaN(v.getTime())) return { ymd: '', ms: null };
    var hasTime = v.getHours() !== 0 || v.getMinutes() !== 0;
    return { ymd: svcYmd(v), ms: hasTime ? v.getTime() : null };
  }
  var s = String(v).trim();
  var ymd = svcYmd(s);
  var t = /(\d{1,2}):(\d{2})\s*(am|pm)?\s*$/i.exec(s);
  if (!ymd || !t || !/[ T]\d{1,2}:\d{2}/.test(s)) return { ymd: ymd, ms: null };
  var h = t[3] ? Number(t[1]) % 12 + (/pm/i.test(t[3]) ? 12 : 0) : Number(t[1]);
  var ms = Date.parse(ymd + 'T' + svcPad(h) + ':' + t[2] + ':00+10:00'); // Brisbane, no daylight saving
  return { ymd: ymd, ms: isNaN(ms) ? null : ms };
}
function afterStart(ev, start) {
  if (!start.ymd) return true;
  if (start.ms !== null) return ev.time !== null ? ev.time >= start.ms : ev.ymd > start.ymd;
  return ev.ymd >= start.ymd;
}

/** The tank rows of the Fuel Stock tab: [{ row, tank, role, fuel, start, startLitres, capacity, low, startMeter }]. */
function readStockTanks(ss) {
  var sheet = ss.getSheetByName(FUEL_STOCK_SHEET);
  if (!sheet || sheet.getLastRow() < 1) return null;
  var width = Math.max(sheet.getLastColumn(), 1);
  var values = sheet.getRange(1, 1, sheet.getLastRow(), width).getValues();
  var headers = values[0].map(function (h) { return String(h).trim(); });
  var c = function (h) { return headers.indexOf(h); };
  if (c('Tank') === -1) return null;
  var out = [];
  for (var i = 1; i < values.length; i++) {
    var name = String(values[i][c('Tank')] || '').trim();
    if (!name) break; // the report starts after the first blank row
    var get = function (h) { return c(h) === -1 ? '' : values[i][c(h)]; };
    var fuel = String(get('Fuel') || '').trim() || (/petrol/i.test(name) ? 'Petrol' : 'Diesel');
    out.push({ row: i + 1, tank: name, role: tankRole(name, fuel), fuel: fuel, start: stockStart(get('Start Date')),
      startLitres: svcNum(get('Starting Litres')), capacity: svcNum(get('Tank Capacity (L)')), low: svcNum(get('Low Level Warning (L)')),
      startMeter: svcNum(get('Starting Meter Reading')) });
  }
  return { sheet: sheet, headers: headers, tanks: out };
}

/** Where a fuel's pump meter starts: { date, reading } from the Fuel Stock tab, else the built-in default. */
function meterStart(ss, fuel) {
  var key = fuelKey(fuel);
  var info = null;
  try { info = readStockTanks(ss || SpreadsheetApp.getActiveSpreadsheet()); } catch (e) { info = null; }
  if (info) {
    var t = info.tanks.filter(function (x) { return x.role === key; })[0];
    if (t) {
      var ms = t.startMeter === null ? null : t.start.ms;
      return { date: t.startMeter === null ? '' : t.start.ymd, time: ms === null ? '' : new Date(ms + 36e6).toISOString().slice(11, 16), ms: ms, reading: t.startMeter };
    }
  }
  var d = DEFAULT_METER_START[key];
  return { date: d.date, time: d.time, ms: meterStartMs(d.date, d.time), reading: d.reading };
}
/** Meter rows from the starting reading's date on (only when a starting reading is set). */
function rowsFromMeterStart(rows, start) {
  if (start.reading === null || start.reading === undefined || !start.date) return rows;
  return rows.filter(function (r) {
    // A start with a time of day (e.g. 14/12/2026 15:20): only records saved at or after that time.
    if (start.ms !== null && start.ms !== undefined && r.time !== null && r.time !== undefined) return r.time >= start.ms;
    var ymd = r.date || (r.time !== null ? svcYmd(new Date(r.time)) : '');
    return !ymd || ymd >= start.date;
  });
}

/** Every fuel movement: pumped out of a tank, delivered into one, dipped. Sorted oldest first. */
function readFuelEvents(ss) {
  var events = [];
  var order = 0;
  var fuel = ss.getSheetByName(FUEL_SHEET_NAME);
  if (fuel && fuel.getLastRow() >= 2) {
    var headers = fuel.getRange(1, 1, 1, Math.max(fuel.getLastColumn(), 1)).getValues()[0].map(function (h) { return String(h).trim(); });
    var n = fuel.getLastRow() - 1;
    var col = function (name) {
      var c = headers.indexOf(name);
      return c === -1 ? null : fuel.getRange(2, c + 1, n, 1).getValues().map(function (x) { return x[0]; });
    };
    var ts = col('Timestamp'), dt = col('Date'), ty = col('Fuel Type'), li = col('Litres'), fr = col('Filled From'), op = col('Opening Total'), cl = col('Closing Total'),
      nt = col('Notes'), dm = col('Destination Machines'), by = col('Filled By');
    for (var i = 0; i < n; i++) {
      var type = ty ? String(ty[i] || '').trim().toLowerCase() : '';
      if (type !== 'diesel' && type !== 'petrol') continue;
      if (nt && /\btest\b/i.test(String(nt[i] || ''))) continue;
      var from = fr ? String(fr[i] || '').trim() : '';
      var opening = op ? svcNum(op[i]) : null, closing = cl ? svcNum(cl[i]) : null;
      var litres = li ? svcNum(String(li[i]).replace(/,/g, '')) : null;
      if (litres === null && opening !== null && closing !== null && closing >= opening) litres = roundL(closing - opening);
      if (litres === null || litres <= 0) continue;
      var base = { ymd: dt ? svcYmd(dt[i]) : '', time: ts ? timeOfStamp(ts[i]) : null, row: i + 2, by: by ? String(by[i] || '') : '' };
      if (!base.ymd && base.time !== null) base.ymd = svcYmd(new Date(base.time));
      var add = function (role, kind, l) { events.push({ role: role, kind: kind, litres: l, ymd: base.ymd, time: base.time, row: base.row, sheet: 'fuel', order: order++, by: base.by }); };
      var mainRole = type === 'petrol' ? 'petrol' : 'diesel';
      if (from === TRAILER_FILL_SOURCE) {
        add('diesel', 'use', litres);            // out of the diesel tank, once
        add('trailer', 'in', litres);            // into the trailer
        var split = 0;
        parseDestinationMachines(dm ? dm[i] : '').forEach(function (d) { split += d.litres || 0; });
        if (split > 0) add('trailer', 'use', roundL(split)); // the machines listed on the fill got it from the trailer
      } else if (from === 'From the diesel trailer (into a machine)') {
        add('trailer', 'use', litres);           // the main tank is NOT reduced again
      } else if (from === 'Farm bowser' || (!from && closing !== null)) {
        add(mainRole, 'use', litres);
      }
      // Jerry can / drum and Service station do not come out of a farm tank.
    }
  }
  var moves = ss.getSheetByName(FUEL_MOVES_SHEET);
  if (moves && moves.getLastRow() >= 2) {
    var mv = moves.getRange(1, 1, moves.getLastRow(), Math.max(moves.getLastColumn(), 1)).getValues();
    var mh = mv[0].map(function (h) { return String(h).trim(); });
    var g = function (r, h) { var c = mh.indexOf(h); return c === -1 ? '' : r[c]; };
    for (var j = 1; j < mv.length; j++) {
      var r = mv[j];
      var entry = String(g(r, 'Entry Type') || '').trim().toLowerCase();
      var kind = /deliver/.test(entry) ? 'delivery' : (/dip|stock/.test(entry) ? 'dip' : '');
      if (!kind) continue;
      if (/\btest\b/i.test(String(g(r, 'Notes') || ''))) continue;
      var l = svcNum(String(g(r, 'Litres')).replace(/,/g, ''));
      if (l === null || l < 0 || (kind === 'delivery' && l === 0)) continue;
      var ev = { role: tankRole(g(r, 'Tank'), g(r, 'Fuel Type')), kind: kind, litres: l, ymd: svcYmd(g(r, 'Date')), time: timeOfStamp(g(r, 'Timestamp')),
        row: j + 1, sheet: 'moves', order: order++, by: String(g(r, 'Done By') || ''), supplier: String(g(r, 'Supplier') || ''), docket: String(g(r, 'Docket / Invoice') || '') };
      if (!ev.ymd && ev.time !== null) ev.ymd = svcYmd(new Date(ev.time));
      events.push(ev);
    }
  }
  events.sort(function (a, b) {
    if (a.ymd !== b.ymd) return a.ymd < b.ymd ? -1 : 1;
    var ta = a.time === null ? 0 : a.time, tb = b.time === null ? 0 : b.time;
    if (ta !== tb) return ta - tb;
    return a.order - b.order;
  });
  return events;
}

/** Works out every tank's balance. Returns { tanks: [...], moves: { row: {...} } } or null when there is no Fuel Stock tab. */
function computeFuelStock(ss, today) {
  var info = readStockTanks(ss);
  if (!info) return null;
  today = today || todayYmd();
  var weekFrom = svcAddDays(today, -6), monthFrom = today.slice(0, 8) + '01';
  var events = readFuelEvents(ss);
  var moves = {};
  var tanks = info.tanks.map(function (t) {
    var s = { tank: t.tank, role: t.role, fuel: t.fuel, row: t.row, startYmd: t.start.ymd, startLitres: t.startLitres, capacity: t.capacity, low: t.low,
      startMeter: t.startMeter, balance: t.startLitres === null ? 0 : t.startLitres, delivered: 0, used: 0, week: 0, month: 0, lastDelivery: null, lastDip: null };
    events.forEach(function (ev) {
      if (ev.role !== t.role) return;
      if (ev.kind === 'use' && ev.ymd) {
        if (ev.ymd >= weekFrom && ev.ymd <= today) s.week += ev.litres;
        if (ev.ymd >= monthFrom && ev.ymd <= today) s.month += ev.litres;
      }
      var counted = afterStart(ev, t.start);
      if (ev.sheet === 'moves' && !counted) { moves[ev.row] = { before: '', variance: '', after: '', check: 'Before the Fuel Stock start date (' + t.start.ymd + ') - not counted' }; return; }
      if (!counted) return;
      if (ev.kind === 'use') { s.balance -= ev.litres; s.used += ev.litres; }
      else if (ev.kind === 'in') { s.balance += ev.litres; s.delivered += ev.litres; }
      else if (ev.kind === 'delivery') {
        var before = s.balance;
        s.balance += ev.litres; s.delivered += ev.litres;
        s.lastDelivery = { ymd: ev.ymd, litres: ev.litres, supplier: ev.supplier, docket: ev.docket };
        moves[ev.row] = { before: roundL(before), variance: '', after: roundL(s.balance), check: 'Delivery added' };
      } else if (ev.kind === 'dip') {
        var book = s.balance;
        var variance = roundL(ev.litres - book);
        var noStart = t.startLitres === null && !s.lastDip;
        s.lastDip = { ymd: ev.ymd, measured: ev.litres, book: roundL(book), variance: variance, noStart: noStart };
        s.balance = ev.litres;
        moves[ev.row] = { before: roundL(book), variance: noStart ? '' : variance, after: roundL(ev.litres),
          check: noStart ? 'First dip - sets the balance' : dipText(variance) };
      }
    });
    s.balance = roundL(s.balance); s.delivered = roundL(s.delivered); s.used = roundL(s.used); s.week = roundL(s.week); s.month = roundL(s.month);
    s.haveStart = t.startLitres !== null || !!s.lastDip;
    s.check = levelCheck(s);
    return s;
  });
  return { tanks: tanks, moves: moves, today: today, info: info };
}

function dipText(variance) {
  if (Math.abs(variance) <= DIP_TOLERANCE_L) return 'Matches the meters (within ' + DIP_TOLERANCE_L + ' L)';
  return variance < 0 ? 'Dip ' + fmtL(-variance) + ' SHORT of the meters' : 'Dip ' + fmtL(variance) + ' OVER the meters';
}
function levelCheck(s) {
  if (!s.haveStart) return 'Starting litres not entered - do a dip / stock-take on the fuel form, or type Starting Litres';
  if (s.balance < 0) return 'Below zero (' + fmtL(s.balance) + ') - check the records or do a dip';
  if (s.capacity !== null && s.balance > s.capacity + 0.5) return 'More than the tank holds (' + fmtL(s.capacity) + ') - check deliveries / starting litres';
  if (s.low !== null && s.balance <= s.low) return 'LOW - ' + fmtL(s.balance) + ' left (warning at ' + fmtL(s.low) + ')';
  return 'OK';
}
function niceYmd(ymd) { return ymd ? svcNiceDate(ymd) : ''; }

/** What the phones get with ?action=lastmeter: the litres left in each tank. */
function stockForPhone(ss) {
  var st = null;
  try { st = computeFuelStock(ss); } catch (e) { st = null; }
  if (!st) return null;
  return { asOf: new Date().toISOString(), tanks: st.tanks.map(function (t) {
    return { tank: t.tank, role: t.role, litres: t.haveStart ? t.balance : null, check: t.check, low: t.low, capacity: t.capacity };
  }) };
}

/** Writes the worked-out columns, the deliveries tab's balance columns and the report under the tank table. */
function recalcFuelStock(ss) {
  ss = ss || SpreadsheetApp.getActiveSpreadsheet();
  var st = computeFuelStock(ss);
  if (!st) return null;
  var sheet = st.info.sheet, headers = st.info.headers;
  var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd') + ' ' + svcPad(new Date().getHours()) + ':' + svcPad(new Date().getMinutes());
  st.tanks.forEach(function (t) {
    var put = {
      'Litres Left': t.haveStart ? t.balance : '',
      'Level Check': t.check,
      'Delivered Since Start (L)': t.delivered,
      'Used Since Start (L)': t.used,
      'Used Last 7 Days (L)': t.week,
      'Used This Month (L)': t.month,
      'Last Delivery': t.lastDelivery ? niceYmd(t.lastDelivery.ymd) + ': ' + fmtL(t.lastDelivery.litres) + (t.lastDelivery.supplier ? ' from ' + t.lastDelivery.supplier : '') + (t.lastDelivery.docket ? ' (docket ' + t.lastDelivery.docket + ')' : '') : '',
      'Last Dip / Stock-take': t.lastDip ? niceYmd(t.lastDip.ymd) + ': dip ' + fmtL(t.lastDip.measured) + (t.lastDip.noStart ? ' (first dip, sets the balance)' : ' vs meters ' + fmtL(t.lastDip.book) + ' - ' + dipText(t.lastDip.variance)) : '',
      'Updated': stamp
    };
    Object.keys(put).forEach(function (h) { setCell(sheet, t.row, headers, h, put[h]); });
  });
  // Balance columns on the deliveries & dips tab
  var mv = ss.getSheetByName(FUEL_MOVES_SHEET);
  if (mv && mv.getLastRow() >= 2) {
    var mh = mv.getRange(1, 1, 1, Math.max(mv.getLastColumn(), 1)).getValues()[0].map(function (h) { return String(h).trim(); });
    var cols = ['Book Balance Before (L)', 'Variance (L)', 'Balance After (L)', 'Stock Check'];
    cols.forEach(function (h) {
      if (mh.indexOf(h) === -1) { mv.getRange(1, mh.length + 1, 1, 1).setValues([[h]]).setFontWeight('bold'); mh.push(h); }
    });
    var n = mv.getLastRow() - 1;
    cols.forEach(function (h, k) {
      var key = ['before', 'variance', 'after', 'check'][k];
      var vals = [];
      for (var r = 2; r <= n + 1; r++) { var m = st.moves[r]; vals.push([m ? m[key] : '']); }
      mv.getRange(2, mh.indexOf(h) + 1, n, 1).setValues(vals);
    });
  }
  writeStockReport(ss, sheet, st);
  return st;
}

/** The report under the tank table: recent deliveries and dips, and litres used per month. */
function writeStockReport(ss, sheet, st) {
  var first = st.info.tanks.length ? st.info.tanks[st.info.tanks.length - 1].row + 2 : 6;
  var width = 10;
  var clearRows = Math.max(sheet.getLastRow() - first + 1, 0);
  if (clearRows > 0) sheet.getRange(first, 1, clearRows, Math.max(sheet.getLastColumn(), width)).clearContent();
  var out = [];
  var pad = function (row) { while (row.length < width) row.push(''); return row; };
  out.push(pad(['Recent deliveries and dips / stock-takes (newest first)']));
  out.push(pad(['Date', 'Tank', 'Entry', 'Litres', 'Supplier', 'Docket', 'Book Balance Before (L)', 'Variance (L)', 'Balance After (L)', 'Done By / Check']));
  var events = readFuelEvents(ss).filter(function (e) { return e.sheet === 'moves'; }).reverse().slice(0, 20);
  var roleName = {};
  st.tanks.forEach(function (t) { roleName[t.role] = t.tank; });
  if (!events.length) out.push(pad(['No deliveries or dips recorded yet. Record them on the Diesel & Petrol form ("What are you recording?").']));
  events.forEach(function (e) {
    var m = st.moves[e.row] || {};
    out.push(pad([niceYmd(e.ymd), roleName[e.role] || e.role, e.kind === 'delivery' ? 'Delivery' : 'Dip / stock-take', e.litres, e.supplier || '', e.docket || '',
      m.before === undefined ? '' : m.before, m.variance === undefined ? '' : m.variance, m.after === undefined ? '' : m.after, [e.by, m.check].filter(String).join(' - ')]));
  });
  out.push(pad(['']));
  out.push(pad(['Litres pumped out per month (all fuel records)']));
  var roles = st.tanks.map(function (t) { return t.role; });
  out.push(pad(['Month'].concat(st.tanks.map(function (t) { return t.tank; }))));
  var months = {};
  readFuelEvents(ss).forEach(function (e) {
    if (e.kind !== 'use' || !e.ymd) return;
    var k = e.ymd.slice(0, 7);
    months[k] = months[k] || {};
    months[k][e.role] = (months[k][e.role] || 0) + e.litres;
  });
  var keys = Object.keys(months).sort().reverse().slice(0, 12);
  if (!keys.length) out.push(pad(['No fuel records yet.']));
  keys.forEach(function (k) { out.push(pad([k].concat(roles.map(function (r) { return roundL(months[k][r] || 0); })))); });
  sheet.getRange(first, 1, out.length, width).setValues(out);
  try {
    sheet.getRange(first, 1, 1, 1).setFontWeight('bold');
    sheet.getRange(first + 1, 1, 1, width).setFontWeight('bold');
  } catch (e) {}
}

/** Orange Level Check unless it says OK; orange Last Dip when the dip was SHORT or OVER. Safe to run again. */
function highlightFuelStock(sheet, headers, rows) {
  var colLetter = function (n) {
    var letter = '';
    for (; n > 0; n = Math.floor((n - 1) / 26)) letter = String.fromCharCode(65 + ((n - 1) % 26)) + letter;
    return letter;
  };
  var kept = (sheet.getConditionalFormatRules() || []).filter(function (r) {
    try { return r.getBooleanCondition().getCriteriaValues().join('').indexOf('kinaginfuelstock') === -1; } catch (e) { return true; }
  });
  var add = function (heading, test) {
    var c = headers.indexOf(heading) + 1;
    if (!c) return;
    var L = colLetter(c);
    kept.push(SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied('=AND(N("kinaginfuelstock")=0,' + test.replace(/X/g, '$' + L + '2') + ')')
      .setBackground('#fcd5a5').setFontColor('#7a3b00').setBold(true)
      .setRanges([sheet.getRange(2, c, Math.max(rows, 1), 1)])
      .build());
  };
  add('Level Check', 'LEN(X)>0,LEFT(X,2)<>"OK"');
  add('Last Dip / Stock-take', 'OR(ISNUMBER(SEARCH("SHORT",X)),ISNUMBER(SEARCH("OVER",X)))');
  sheet.setConditionalFormatRules(kept);
}

/** Creates the Fuel Stock and Fuel Deliveries & Dips tabs when missing. Existing rows and typed values are never overwritten. */
function setupFuelStock(ss) {
  ss = ss || SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(FUEL_STOCK_SHEET);
  var created = false;
  if (!sheet) { sheet = ss.insertSheet(FUEL_STOCK_SHEET); created = true; }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, FUEL_STOCK_HEADERS.length).setValues([FUEL_STOCK_HEADERS]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  } else {
    var have = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0].map(function (h) { return String(h).trim(); });
    var missing = FUEL_STOCK_HEADERS.filter(function (h) { return have.indexOf(h) === -1; });
    if (missing.length) sheet.getRange(1, have.length + 1, 1, missing.length).setValues([missing]).setFontWeight('bold');
  }
  var info = readStockTanks(ss);
  var headers = info.headers;
  var haveRoles = {};
  info.tanks.forEach(function (t) { haveRoles[t.role] = true; });
  var nextRow = info.tanks.length ? info.tanks[info.tanks.length - 1].row + 1 : 2;
  var added = 0;
  FUEL_STOCK_SEED.forEach(function (seed) {
    if (haveRoles[tankRole(seed[0], seed[1])]) return;
    // insert above any report rows so the tank table stays one block
    if (sheet.getLastRow() >= nextRow && sheet.insertRowBefore) sheet.insertRowBefore(nextRow);
    var row = headers.map(function (h) {
      var k = ['Tank', 'Fuel', 'Start Date', 'Starting Litres', 'Tank Capacity (L)', 'Low Level Warning (L)', 'Starting Meter Reading'].indexOf(h);
      return k === -1 ? '' : seed[k];
    });
    sheet.getRange(nextRow, 1, 1, row.length).setValues([row]);
    nextRow++; added++;
  });
  info = readStockTanks(ss);
  var rows = info.tanks.length;
  try {
    FUEL_STOCK_TYPED.forEach(function (h) {
      var c = headers.indexOf(h) + 1;
      if (c) sheet.getRange(2, c, rows, 1).setBackground('#fff2cc');
    });
    var dc = headers.indexOf('Start Date') + 1;
    if (dc) sheet.getRange(2, dc, rows, 1).setNumberFormat('dd/mm/yyyy');
    Object.keys(FUEL_STOCK_NOTES).forEach(function (h) {
      var c = headers.indexOf(h) + 1;
      if (c) sheet.getRange(1, c, 1, 1).setNote(FUEL_STOCK_NOTES[h]);
    });
    highlightFuelStock(sheet, headers, rows);
  } catch (e) {}
  var mv = ss.getSheetByName(FUEL_MOVES_SHEET);
  if (!mv) mv = ss.insertSheet(FUEL_MOVES_SHEET);
  if (mv.getLastRow() === 0) {
    var mh = getHeadersForType('fuelstock');
    mv.getRange(1, 1, 1, mh.length).setValues([mh]).setFontWeight('bold');
    mv.setFrozenRows(1);
  }
  var st = recalcFuelStock(ss);
  return { created: created, added: added, stock: st };
}

function setupFuelStockMenu() {
  var r = setupFuelStock();
  var lines = (r.stock ? r.stock.tanks : []).map(function (t) { return t.tank + ': ' + (t.haveStart ? fmtL(t.balance) : 'starting litres not set') + ' (' + t.check + ')'; });
  showMessage('Fuel Stock is set up. Yellow cells are yours to change (start date, starting litres, capacity, low-level warning, starting meter reading).\n\n' + lines.join('\n'));
}
function recalcFuelStockMenu() {
  var st = recalcFuelStock();
  if (!st) { showMessage('There is no Fuel Stock tab yet. Use Kinagin > Set up fuel stock first.'); return; }
  showMessage(st.tanks.map(function (t) { return t.tank + ': ' + (t.haveStart ? fmtL(t.balance) : 'starting litres not set') + ' (' + t.check + ')'; }).join('\n'));
}
// ==== end Version 11 ====

// Version 5: the sync key is required. Returns null when the key is right, else an error object.
function keyProblem(provided) {
  var expected = PropertiesService.getScriptProperties().getProperty('KINAGIN_TOKEN');
  if (!expected) {
    return { status: 'error', code: 'nokey', message: 'The Google Sheet has no sync key yet. The farm admin must add the KINAGIN_TOKEN script property and redeploy.' };
  }
  if (!sameText(String(provided || ''), String(expected))) {
    return { status: 'error', code: 'key', message: 'Sync key missing or wrong. Enter the farm sync key in Cloud Sync Settings.' };
  }
  return null;
}

// Compares every character so the time taken does not reveal how much of the key matched.
function sameText(a, b) {
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    var data = JSON.parse(e.postData.contents);

    var badKey = keyProblem(data.token);
    if (badKey) {
      badKey.id = data.id;
      badKey.version = SCRIPT_VERSION;
      return jsonOut(badKey);
    }
    delete data.token;
    var authHash = String(data.authHash || '');
    delete data.authHash; // a hash is checked, never stored
    // Phone-only sync bookkeeping is not stored
    ['syncStatus', 'syncAttempts', 'lastAttempt', 'syncError', 'syncedAt'].forEach(function (k) { delete data[k]; });

    locked = lock.tryLock(25000);
    if (!locked) return jsonOut({ status: 'error', message: 'Sheet busy, will retry' });

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var type = String(data.type || 'Unknown').toLowerCase();

    if (data.id !== undefined && data.id !== null && data.id !== '' && isDuplicate(ss, data.id)) {
      return jsonOut({ status: 'duplicate', id: data.id, version: SCRIPT_VERSION });
    }

    if (LOCKED_TYPES.indexOf(type) !== -1) {
      var denied = checkAuth(ss, data.authName, authHash, type);
      if (denied) return jsonOut({ status: 'error', code: 'auth', message: denied, id: data.id, version: SCRIPT_VERSION });
    } else {
      delete data.authName;
    }

    // Version 9: readings are numbers only (letters like "km" are stripped).
    cleanReadingFields(type, data);
    cleanDestinations(type, data);

    if (data.photo) data.photo = storeImage(data.photo, type + '-' + (data.id || Date.now()) + '.jpg');
    if (data.signature) data.signature = storeImage(data.signature, 'signature-' + (data.id || Date.now()) + '.jpg');

    var sheetName = SHEET_NAMES[type] || 'Other';
    var sheet = ss.getSheetByName(sheetName);
    if (!sheet) sheet = ss.insertSheet(sheetName);

    var wanted = getHeadersForType(type);
    var headers;
    var newCheckColumn = false;
    if (sheet.getLastRow() === 0) {
      newCheckColumn = wanted.indexOf('Opening Check') !== -1 || wanted.indexOf(SPLIT_CHECK_HEADING) !== -1 || wanted.indexOf('Training Check') !== -1;
      sheet.appendRow(wanted);
      sheet.getRange(1, 1, 1, wanted.length).setFontWeight('bold');
      sheet.setFrozenRows(1);
      headers = wanted;
    } else {
      headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0].map(function (h) { return String(h); });
      var missing = wanted.filter(function (h) { return headers.indexOf(h) === -1; });
      if (missing.length) {
        // Always add at the end so existing rows keep their columns
        sheet.getRange(1, headers.length + 1, 1, missing.length).setValues([missing]);
        sheet.getRange(1, headers.length + 1, 1, missing.length).setFontWeight('bold');
        headers = headers.concat(missing);
        newCheckColumn = missing.indexOf('Opening Check') !== -1 || missing.indexOf(SPLIT_CHECK_HEADING) !== -1 || missing.indexOf('Training Check') !== -1;
      }
    }

    if (type === 'fuel' && !data.assetId && data.equipment) data.assetId = assetIdForName(ss, data.equipment);
    if (type === 'fuel' && !data.assetId && /^(other|)$/i.test(String(data.equipment || '').trim())) data.assetId = assetIdFromNotes(data.notes);
    // Version 9: an older phone app sends no opening check, so the Sheet works it out (before this row is added).
    if (type === 'fuel' && !data.openingCheck) {
      try { data.openingCheck = sheetOpeningCheck(sheet, headers, data); } catch (chkErr) { data.openingCheck = ''; }
    }
    ica30Prepare(ss, type, data);
    if (type === 'prestart') prestartPrepare(data);
    // Version 11: a picker training session writes one row per attendee; everything else one row.
    ica30RowsFor(type, data).forEach(function (rowData) {
      var valuesByHeader = buildValueMap(rowData, type);
      var row = headers.map(function (h) {
        return cellSafe(valuesByHeader[h] !== undefined ? valuesByHeader[h] : '');
      });
      sheet.appendRow(row);
    });
    if (type === 'fuel' && newCheckColumn) { try { highlightOpeningCheck(sheet); } catch (hlErr) {} }
    if ((isIca30Type(type) && sheet.getLastRow() === 2) || (type === 'training' && (newCheckColumn || sheet.getLastRow() === 2))) { try { ica30Highlight(sheet, type); } catch (icaErr) {} }

    // Full JSON backup (also used to spot duplicates)
    var fullSheet = ss.getSheetByName('FullRecords');
    if (!fullSheet) {
      fullSheet = ss.insertSheet('FullRecords');
      fullSheet.appendRow(['Timestamp', 'Type', 'Full JSON']);
    }
    var backup = {};
    Object.keys(data).forEach(function (key) { backup[key] = data[key]; });
    if (backup.photo && String(backup.photo).length > 200) backup.photo = '[photo stored on the form sheet]';
    if (backup.signature && String(backup.signature).length > 200) backup.signature = '[signature stored on the form sheet]';
    fullSheet.appendRow([data.timestamp || new Date().toISOString(), type, JSON.stringify(backup)]);

    // The record is already saved; a problem with the schedule must not make the phone resend it.
    var service = null;
    if (type === 'prestart') {
      try { ensurePrestartSheet(ss); highlightPrestart(ss.getSheetByName(PRESTART_SHEET)); } catch (psErr) {}
      try { if (data.faultId) addFaultFromPrestart(ss, data); } catch (fErr) {}
    }
    var faultFix = null;
    if (type === 'service') {
      try { faultFix = fixFaultsFromService(ss, data); } catch (ffErr) { faultFix = { error: String(ffErr) }; }
    }
    // Version 15: a pre-start reading updates Current Readings like a fuel reading (never adds a schedule row by itself unless the asset tracks service).
    if (type === 'fuel' || type === 'service' || type === 'prestart') {
      if (type === 'prestart') {
        try { service = { reading: applyFormReading(ss, String(data.assetId || '').trim(), svcNum(data.odometer), svcNum(data.engineHours), svcYmd(data.date) || todayYmd(), String(data.operator || data.completedBy || '')) }; } catch (svcErr) { service = { error: String(svcErr) }; }
      } else {
        try { service = updateScheduleFromRecord(ss, type, data); } catch (svcErr) { service = { error: String(svcErr) }; }
      }
    }
    // Version 11: tank balances (the record is already saved; a problem here must not make the phone resend it).
    if (type === 'fuel' || type === 'fuelstock') {
      try {
        if (ss.getSheetByName(FUEL_STOCK_SHEET)) recalcFuelStock(ss);
        else if (type === 'fuelstock') setupFuelStock(ss);
      } catch (stockErr) {}
    }
    var reply = { status: 'ok', sheet: sheetName, id: data.id, version: SCRIPT_VERSION };
    if (service) reply.service = service;
    if (faultFix) reply.faults = faultFix;
    if (type === 'prestart' && data.faultId) reply.faultId = data.faultId;
    return jsonOut(reply);
  } catch (err) {
    return jsonOut({ status: 'error', message: err.toString() });
  } finally {
    if (locked) lock.releaseLock();
  }
}

function lockedType(type) {
  return LOCKED_TYPES.indexOf(String(type)) !== -1;
}

function normName(name) {
  return String(name === undefined || name === null ? '' : name).trim().toLowerCase();
}

/** Creates the Employees tab and seeds the current name list when it is missing or empty. Safe to run by hand from the editor. */
function ensureEmployeesSheet(ss) {
  ss = ss || SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(EMPLOYEES_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(EMPLOYEES_SHEET);
    sheet.appendRow(EMPLOYEES_HEADERS);
    sheet.getRange(1, 1, 1, EMPLOYEES_HEADERS.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  if (sheet.getLastRow() < 2) {
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(EMPLOYEES_HEADERS);
      sheet.getRange(1, 1, 1, EMPLOYEES_HEADERS.length).setFontWeight('bold');
      sheet.setFrozenRows(1);
    }
    SEED_EMPLOYEES.forEach(function (name) {
      sheet.appendRow([name, 'yes']);
    });
  }
  return sheet;
}

/** Active employee names from the Employees tab. Blank Active counts as active. */
function readEmployees(ss) {
  var sheet = ensureEmployeesSheet(ss);
  if (sheet.getLastRow() < 2) return [];
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues();
  var names = [];
  var seen = {};
  values.forEach(function (r) {
    var name = String(r[0] === null || r[0] === undefined ? '' : r[0]).trim();
    if (!name) return;
    var activeText = String(r[1] === null || r[1] === undefined ? '' : r[1]).trim().toLowerCase();
    if (['no', 'n', 'false', '0', 'inactive'].indexOf(activeText) !== -1) return;
    var key = name.toLowerCase();
    if (seen[key]) return;
    seen[key] = true;
    names.push(name);
  });
  return names;
}

/** Creates the Users tab with headings when it is missing. Safe to run by hand from the editor. */
function ensureUsersSheet(ss) {
  ss = ss || SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(USERS_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(USERS_SHEET);
    sheet.appendRow(USERS_HEADERS);
    sheet.getRange(1, 1, 1, USERS_HEADERS.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
    // Plain text, so a PIN such as 0123 keeps its leading zero
    sheet.getRange('B:B').setNumberFormat('@');
  }
  return sheet;
}

/** Random salt, made once and kept in Script Properties. It is sent to phones with the hashes. */
function getPinSalt() {
  var props = PropertiesService.getScriptProperties();
  var salt = props.getProperty('KINAGIN_PIN_SALT');
  if (!salt) {
    salt = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty('KINAGIN_PIN_SALT', salt);
  }
  return salt;
}

/** Salted SHA-256 (hex). Must match pinHash() in index.html: sha256(salt:name:pin). */
function hashPin(salt, name, pin) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(salt) + ':' + normName(name) + ':' + String(pin), Utilities.Charset.UTF_8);
  return bytes.map(function (b) {
    var v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

/** Active users from the Users tab: [{name, pin, role}]. PINs are 4-8 digits; other rows are skipped. */
function readUsers(ss) {
  var sheet = ensureUsersSheet(ss);
  if (sheet.getLastRow() < 2) return [];
  var width = Math.max(sheet.getLastColumn(), 4);
  var heads = sheet.getRange(1, 1, 1, width).getValues()[0].map(function (h) { return String(h).trim(); });
  var icaCol = heads.indexOf(ICA30_ACCESS_HEADING);
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, width).getValues();
  var users = [];
  values.forEach(function (r) {
    var name = String(r[0] === null || r[0] === undefined ? '' : r[0]).trim();
    var pin = (r[1] === null || r[1] === undefined) ? '' : String(r[1]).trim();
    if (typeof r[1] === 'number' && pin.length < 4) pin = ('0000' + pin).slice(-4); // 0123 typed into a number cell
    if (!name || !/^\d{4,8}$/.test(pin)) return;
    var role = String(r[2] || '').trim().toLowerCase() === 'admin' ? 'admin' : 'worker';
    var activeText = String(r[3] === null || r[3] === undefined ? '' : r[3]).trim().toLowerCase();
    if (['no', 'n', 'false', '0', 'inactive'].indexOf(activeText) !== -1) return; // blank counts as active
    users.push({ name: name, pin: pin, role: role, ica: ica30AccessFrom(icaCol === -1 ? '' : r[icaCol], role) });
  });
  return users;
}

/** What phones download: no PINs, only salted hashes. */
function usersForPhone(ss) {
  var salt = getPinSalt();
  return readUsers(ss).map(function (u) {
    return { name: u.name, role: u.role, ica: u.ica, hash: hashPin(salt, u.name, u.pin) };
  });
}

/** Returns '' when authName + authHash belong to an active admin, otherwise the reason for refusing. */
function checkAuth(ss, authName, authHash, type) {
  var name = String(authName || '').trim();
  if (!name || !authHash) {
    return 'This form needs a PIN. The record has no name + PIN authorisation. Open the form, enter an admin PIN and save it again.';
  }
  var users = readUsers(ss);
  if (!users.length) return 'No PIN users set up yet. Add them in the Users tab of the Sheet.';
  var salt = getPinSalt();
  var sameName = users.filter(function (u) { return normName(u.name) === normName(name); });
  if (!sameName.length) return 'Not authorised: "' + name + '" is not an active user in the Users tab.';
  var matched = sameName.filter(function (u) { return hashPin(salt, u.name, u.pin) === String(authHash); });
  if (!matched.length) return 'Not authorised: the PIN for "' + name + '" does not match the Users tab (was it changed?).';
  if (isIca30Type(type)) {
    if (!matched.some(function (u) { return u.ica; })) return 'Not authorised: "' + name + '" does not have ICA-30 access (Users tab, column "' + ICA30_ACCESS_HEADING + '").';
    return '';
  }
  if (!matched.some(function (u) { return u.role === 'admin'; })) return 'Not authorised: "' + name + '" is a worker. Only admins can use this form.';
  return '';
}

/** True when FullRecords already holds a record with this id. */
function isDuplicate(ss, id) {
  var fullSheet = ss.getSheetByName('FullRecords');
  if (!fullSheet || fullSheet.getLastRow() < 2) return false;
  var range = fullSheet.getRange(2, 3, fullSheet.getLastRow() - 1, 1);
  var idText = String(id);
  var needle = /^\d+$/.test(idText) ? '"id":' + idText + ',' : '"id":' + JSON.stringify(idText) + ',';
  var found = range.createTextFinder(needle).matchCase(true).matchEntireCell(false).findNext();
  return !!found;
}

/** Stop text that starts with = + - @ being run as a formula. Numbers are left alone. */
function cellSafe(value) {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'string') return value;
  if (/^[=+\-@]/.test(value) && !/^-?\d+(\.\d+)?$/.test(value)) return "'" + value;
  return value;
}

function storeImage(dataUrl, filename) {
  var text = String(dataUrl || '');
  if (text.indexOf('data:') !== 0) return text;
  try {
    var parts = text.split(',');
    var mimeMatch = parts[0].match(/data:([^;]+)/);
    var mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    var blob = Utilities.newBlob(Utilities.base64Decode(parts[1]), mime, filename);
    var folders = DriveApp.getFoldersByName('Kinagin Farm Photos');
    var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder('Kinagin Farm Photos');
    var file = folder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return 'https://lh3.googleusercontent.com/d/' + file.getId();
  } catch (err) {
    return text;
  }
}

function safe(value) {
  return (value === undefined || value === null) ? '' : value;
}

// Header lists. The first part of the six original lists is unchanged; the FSQ5
// fields follow, then COMMON_TAIL. Existing tabs get any missing ones at the end.
function getHeadersForType(type) {
  var base;
  switch (type) {
    case 'spray':
      base = ['Timestamp', 'Date', 'Start Time', 'Block', 'Crop', 'Spray Type', 'Products', 'Batches', 'Rates', 'Withholding Periods', 'Target Pests', 'Sprayer', 'Wind Speed', 'Wind Direction', 'Applicator', 'Notes',
        'Finish Time', 'Total Volume (L)', 'Tanks', 'Area (ha)', 'Wind', 'APVMA No.', 'Earliest Harvest Date', 'Reason', 'Temperature (C)', 'Drift Incident', 'Drift Details'];
      break;
    case 'insect':
      base = ['Timestamp', 'Date', 'Block', 'Crop', 'Trap ID', 'Insects', 'Counts', 'Photo', 'Recorded By', 'Notes',
        'Exotic Pest Suspected', 'Reported To Hotline'];
      break;
    case 'irrigation':
      base = ['Timestamp', 'Date', 'Block', 'Crop', 'Duration (hrs)', 'Method', 'Operator', 'Notes',
        'Water Source', 'Volume'];
      break;
    case 'fertigation':
      base = ['Timestamp', 'Date', 'Block', 'Crop', 'Product', 'Rate', 'Method', 'Operator', 'Notes',
        'Batch', 'Quantity Applied', 'Equipment', 'Wind'];
      break;
    case 'harvest':
      base = ['Timestamp', 'Date', 'Block', 'Bin Owner', 'Crop', 'Variety', 'Bin Numbers', 'Quantity', 'Destination', 'Recorded By', 'Notes',
        'Lot ID', 'Picker / Crew', 'Weight (kg)', 'Delivery Docket', 'Customer', 'Bins Checked', 'Block Checked', 'WHP Check'];
      break;
    case 'fuel':
      base = ['Timestamp', 'Date', 'Fuel Type', 'Vehicle', 'Opening Total', 'Closing Total', 'Litres', 'Hours/Odo', 'Filled By', 'Notes', 'Signature',
        'Filled From', 'Odometer (km)', 'Engine Hours', 'Meter Gap (L)'];
      break;
    case 'chemical':
      base = ['Timestamp', 'Date', 'Movement', 'Product', 'APVMA No.', 'Batch', 'Expiry', 'Quantity', 'Unit', 'Supplier', 'Invoice', 'Disposal Method', 'Storage Location', 'Stock After', 'Notes'];
      break;
    case 'calibration':
      base = ['Timestamp', 'Date', 'Equipment', 'Method', 'Target Output', 'Measured Output', 'Unit', 'Variance (%)', 'Result', 'Action Taken', 'Next Due', 'Calibrated By', 'Notes'];
      break;
    case 'maintenance':
      base = ['Timestamp', 'Date', 'Activity', 'Equipment / Area', 'Details', 'Chemicals Used', 'Tools Accounted For', 'Area Left Clean', 'Done By', 'Notes'];
      break;
    case 'car':
      base = ['Timestamp', 'Date Raised', 'Source', 'Problem', 'Root Cause', 'Occurred Before', 'Short-term Fix', 'Long-term Fix', 'Responsible', 'Due Date', 'Status', 'Effective', 'Verified By', 'Date Verified', 'Notes'];
      break;
    case 'training':
      base = ['Timestamp', 'Date', 'Trainee', 'Topic', 'Trainer / Provider', 'Expiry', 'Certificate No.', 'Competency Checked', 'Notes'];
      break;
    case 'fuelstock':
      base = FUEL_MOVES_HEADERS.slice();
      break;
    case 'service':
      base = ['Timestamp', 'Date', 'Asset ID', 'Asset', 'Service Type', 'Odometer (km)', 'Engine Hours', 'Work Done', 'Parts Used', 'Done By', 'Cost ($)', 'Photo', 'Notes', 'Faults Fixed'];
      break;
    case 'prestart':
      return PRESTART_HEADERS.slice();
    case 'visitor':
      base = ['Timestamp', 'Date', 'Visitor', 'Company', 'Purpose', 'Time In', 'Time Out', 'Health Declaration', 'Hygiene Briefing', 'Host', 'Notes'];
      break;
    default:
      if (V5_NEW_TYPES.indexOf(type) !== -1) {
        base = ['Timestamp'];
        break;
      }
      return ['Timestamp', 'Type', 'Data'].concat(COMMON_TAIL);
  }
  (V5_FIELDS[type] || []).forEach(function (f) { if (base.indexOf(f[0]) === -1) base.push(f[0]); });
  (V6_FIELDS[type] || []).forEach(function (f) { if (base.indexOf(f[0]) === -1) base.push(f[0]); });
  (V7_FIELDS[type] || []).forEach(function (f) { if (base.indexOf(f[0]) === -1) base.push(f[0]); });
  (V9_FIELDS[type] || []).forEach(function (f) { if (base.indexOf(f[0]) === -1) base.push(f[0]); });
  (V9B_FIELDS[type] || []).forEach(function (f) { if (base.indexOf(f[0]) === -1) base.push(f[0]); });
  if (V5_NEW_TYPES.indexOf(type) !== -1 && base.indexOf('Notes') === -1) base.push('Notes');
  var tail = COMMON_TAIL.filter(function (h) { return base.indexOf(h) === -1; });
  return base.concat(tail, lockedType(type) ? ['Authorised By'] : []);
}

function buildValueMap(data, type) {
  var d = function (k) { return safe(data[k]); };
  var map = {
    'Timestamp': d('timestamp'),
    'Date': d('date'),
    'Notes': d('notes'),
    'Record ID': data.recordId ? data.recordId : (data.id ? 'KF-' + String(type).toUpperCase() + '-' + data.id : ''),
    'Completed By': d('completedBy') || safe(data.applicator || data.operator || data.recorder || ''),
    'Business': d('business'),
    'Form Version': d('formVersion') || 'pre-FSQ5',
    'Saved On Phone': d('savedOnPhone'),
    'Authorised By': lockedType(type) ? d('authName') : ''
  };
  var add = function (obj) { Object.keys(obj).forEach(function (k) { map[k] = obj[k]; }); };

  switch (type) {
    case 'spray':
      var wind = data.wind || [data.windSpeed ? data.windSpeed + ' km/h' : '', d('windDirection')].join(' ').trim();
      var whpEhd = [data.whp ? 'WHP ' + data.whp + ' d' : '', data.ehd ? 'EHD ' + data.ehd : ''].filter(String).join('; ');
      add({
        'Start Time': d('startTime'), 'Finish Time': d('finishTime'), 'Block': d('block'), 'Crop': d('crop'),
        'Spray Type': d('sprayType'),
        'Products': d('product'), 'Product': d('product'),
        'Batches': d('batch'), 'Batch': d('batch'),
        'Rates': d('rate'), 'Rate': d('rate'),
        'Withholding Periods': d('whp'), 'WHP/EHD': whpEhd,
        'Target Pests': d('target'), 'Target': d('target'),
        'Sprayer': d('equipment'), 'Equipment': d('equipment'),
        'Wind Speed': d('windSpeed'), 'Wind Direction': d('windDirection'), 'Wind': wind,
        'Applicator': d('applicator'),
        'Total Volume (L)': d('totalVolume'), 'Quantity': data.quantity || (data.totalVolume ? data.totalVolume + ' L' : ''),
        'Tanks': d('tanks'), 'Area (ha)': d('areaHa'), 'APVMA No.': d('apvma'),
        'Earliest Harvest Date': d('ehd'), 'Reason': d('reason'), 'Temperature (C)': d('temperature'),
        'Drift Incident': d('driftIncident'), 'Drift Details': d('driftDetails')
      });
      break;
    case 'insect':
      add({
        'Block': d('block'), 'Crop': d('crop'), 'Trap ID': d('trapId'),
        'Insects': d('pest'), 'Pest': d('pest'), 'Counts': d('count'), 'Count': d('count'),
        'Photo': d('photo'), 'Recorded By': d('recorder'),
        'Exotic Pest Suspected': d('exoticSuspected'), 'Reported To Hotline': d('hotlineReported')
      });
      break;
    case 'irrigation':
      add({
        'Block': d('block'), 'Crop': d('crop'), 'Duration (hrs)': d('duration'), 'Method': d('method'),
        'Operator': d('operator'), 'Water Source': d('waterSource'), 'Volume': d('volume')
      });
      break;
    case 'fertigation':
      add({
        'Block': d('block'), 'Crop': d('crop'), 'Product': d('product'), 'Rate': d('rate'), 'Method': d('method'),
        'Operator': d('operator'), 'Batch': d('batch'), 'Quantity Applied': d('quantityApplied'),
        'Equipment': d('equipmentUsed'), 'Wind': d('wind')
      });
      break;
    case 'harvest':
      add({
        'Block': d('block'), 'Bin Owner': d('binOwner'), 'Crop': d('crop'), 'Variety': d('variety'),
        'Bin Numbers': d('binNumbers'), 'Quantity': d('quantity'), 'Destination': d('destination'),
        'Recorded By': d('recorder'), 'Lot ID': d('lotId'), 'Picker / Crew': d('crew'), 'Weight (kg)': d('weightKg'),
        'Delivery Docket': d('docket'), 'Customer': d('customer'), 'Bins Checked': d('binCheck'),
        'Block Checked': d('blockCheck'), 'WHP Check': d('whpCheck')
      });
      break;
    case 'fuel':
      add({
        'Fuel Type': d('fuelType'), 'Vehicle': d('equipment'), 'Equipment': d('equipment'),
        'Opening Total': d('openingTotal'), 'Closing Total': d('closingTotal'), 'Litres': d('litres'),
        'Hours/Odo': d('hours'), 'Filled By': d('operator'), 'Signature': d('signature'),
        'Filled From': d('fillSource'), 'Odometer (km)': d('odometer'), 'Engine Hours': d('engineHours'),
        'Meter Gap (L)': d('meterGap')
      });
      break;
    case 'fuelstock':
      add({
        'Entry Type': d('entryType'), 'Fuel Type': d('fuelType'), 'Tank': d('tank'), 'Litres': d('litres'),
        'Supplier': d('supplier'), 'Docket / Invoice': d('docket'), 'How Measured': d('dipMethod'), 'Done By': d('operator')
      });
      break;
    case 'service':
      add({
        'Asset ID': d('assetId'), 'Asset': d('assetName'), 'Service Type': d('serviceType'),
        'Odometer (km)': d('odometer'), 'Engine Hours': d('engineHours'), 'Work Done': d('workDone'),
        'Parts Used': d('parts'), 'Done By': d('doneBy'), 'Cost ($)': d('cost'), 'Photo': d('photo'),
        'Faults Fixed': Array.isArray(data.fixedFaultIds) ? data.fixedFaultIds.join('; ') : d('fixedFaultIds')
      });
      break;
    case 'prestart':
      add({
        'Asset ID': d('assetId'), 'Machine': d('assetName') || d('equipment'), 'Operator': d('operator'), 'Odometer (km)': d('odometer'),
        'Engine Hours': d('engineHours'), 'Status': d('prestartStatus'), 'Fault Items': d('faultItems'), 'Fault Description': d('faultDescription'),
        'Photo': d('photo'), 'Pre-start Check': d('prestartCheck')
      });
      break;
    case 'chemical':
      add({
        'Movement': d('movement'), 'Product': d('product'), 'APVMA No.': d('apvma'), 'Batch': d('batch'),
        'Expiry': d('expiry'), 'Quantity': d('quantity'), 'Unit': d('unit'), 'Supplier': d('supplier'),
        'Invoice': d('invoice'), 'Disposal Method': d('disposalMethod'), 'Storage Location': d('location'),
        'Stock After': d('stockAfter')
      });
      break;
    case 'calibration':
      add({
        'Equipment': d('equipment'), 'Method': d('method'), 'Target Output': d('targetOutput'),
        'Measured Output': d('measuredOutput'), 'Unit': d('unit'), 'Variance (%)': d('variancePct'),
        'Result': d('result'), 'Action Taken': d('actionTaken'), 'Next Due': d('nextDue'), 'Calibrated By': d('calibratedBy')
      });
      break;
    case 'maintenance':
      add({
        'Activity': d('activity'), 'Equipment / Area': d('equipmentArea'), 'Details': d('details'),
        'Chemicals Used': d('chemicalsUsed'), 'Tools Accounted For': d('toolsAccounted'),
        'Area Left Clean': d('areaClean'), 'Done By': d('doneBy')
      });
      break;
    case 'car':
      add({
        'Date Raised': d('date'), 'Source': d('source'), 'Problem': d('problem'), 'Root Cause': d('rootCause'),
        'Occurred Before': d('occurredBefore'), 'Short-term Fix': d('shortFix'), 'Long-term Fix': d('longFix'),
        'Responsible': d('responsible'), 'Due Date': d('dueDate'), 'Status': d('status'), 'Effective': d('effective'),
        'Verified By': d('verifiedBy'), 'Date Verified': d('verifiedDate')
      });
      break;
    case 'training':
      add({
        'Trainee': d('trainee'), 'Topic': d('topic'), 'Trainer / Provider': d('trainer'), 'Expiry': d('expiry'),
        'Certificate No.': d('certificateNo'), 'Competency Checked': d('competencyChecked')
      });
      break;
    case 'visitor':
      add({
        'Visitor': d('visitorName'), 'Company': d('company'), 'Purpose': d('purpose'), 'Time In': d('timeIn'),
        'Time Out': d('timeOut'), 'Health Declaration': d('healthDeclaration'), 'Hygiene Briefing': d('hygieneBriefed'),
        'Host': d('host')
      });
      break;
    default:
      if (V5_NEW_TYPES.indexOf(type) === -1) add({ 'Type': type, 'Data': JSON.stringify(data) });
  }
  (V5_FIELDS[type] || []).forEach(function (f) { map[f[0]] = d(f[1]); });
  (V6_FIELDS[type] || []).forEach(function (f) { map[f[0]] = d(f[1]); });
  (V7_FIELDS[type] || []).forEach(function (f) { map[f[0]] = d(f[1]); });
  (V9_FIELDS[type] || []).forEach(function (f) { map[f[0]] = d(f[1]); });
  (V9B_FIELDS[type] || []).forEach(function (f) { map[f[0]] = d(f[1]); });
  return map;
}

function formatCell(cell, header, tz) {
  if (cell instanceof Date) {
    if (cell.getFullYear() < 1901) return Utilities.formatDate(cell, tz, 'HH:mm');
    if (header === 'Timestamp') return Utilities.formatDate(cell, tz, "yyyy-MM-dd'T'HH:mm:ss");
    return Utilities.formatDate(cell, tz, 'yyyy-MM-dd');
  }
  return cell === null || cell === undefined ? '' : cell;
}

// Version 16: report reads leave embedded photos in the Sheet. The report page
// downloads small record lists first, then only the images in the chosen view.
function reportImageHeader(h) { return /photo|signature/i.test(String(h || '')); }
function reportImageIdentity(obj) {
  return String(obj['Record ID'] || obj['Timestamp'] || '');
}
function reportImageMarker(type, row, col, obj) {
  return 'kinagin-image:' + type + ':' + row + ':' + col + ':' + encodeURIComponent(reportImageIdentity(obj));
}

function reportImageBackup(ss, type) {
  var known = Object.create(null);
  try {
    var full = ss.getSheetByName('FullRecords');
    if (!full || full.getLastRow() < 2) return known;
    var data = full.getRange(2, 2, full.getLastRow() - 1, 2).getValues();
    data.forEach(function (r) {
      if (String(r[0]) !== type) return;
      try {
        var d = JSON.parse(String(r[1] || '{}'));
        if (d.recordId) known[String(d.recordId)] = d.photo || '';
        if (d.id !== undefined && d.id !== null && d.id !== '') {
          known['KF-' + type.toUpperCase() + '-' + d.id] = d.photo || '';
        }
      } catch (e) { /* manual or damaged backup row */ }
    });
  } catch (e) { /* if the backup cannot be read, check photos when they are opened */ }
  return known;
}

function readLightReport(ss, sheet, type) {
  var lastRow = sheet.getLastRow(), lastCol = sheet.getLastColumn();
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h); });
  var values = [];
  for (var i = 1; i < lastRow; i++) values.push(new Array(lastCol));
  // Most insect trap photos are stored inline. Skip that column for the summary;
  // FullRecords says whether each record saved a photo.
  function skipped(j) { return type === 'insect' && headers[j] === 'Photo'; }
  for (var start = 0; start < lastCol; ) {
    if (skipped(start)) { start++; continue; }
    var end = start;
    while (end + 1 < lastCol && !skipped(end + 1)) end++;
    var part = sheet.getRange(2, start + 1, lastRow - 1, end - start + 1).getValues();
    for (var r = 0; r < part.length; r++) {
      for (var c = start; c <= end; c++) values[r][c] = part[r][c - start];
    }
    start = end + 1;
  }
  var backup = type === 'insect' ? reportImageBackup(ss, type) : {};
  var tz = Session.getScriptTimeZone();
  var rows = [];
  values.forEach(function (r, i) {
    if (!r.some(function (cell) { return cell !== '' && cell !== null && cell !== undefined; })) return;
    var obj = {};
    headers.forEach(function (h, j) { obj[h] = formatCell(r[j], h, tz); });
    headers.forEach(function (h, j) {
      if (!reportImageHeader(h)) return;
      var value = obj[h];
      if (skipped(j)) {
        var id = String(obj['Record ID'] || '');
        if (id && Object.prototype.hasOwnProperty.call(backup, id)) {
          var saved = String(backup[id] || '');
          if (!saved) { obj[h] = ''; return; }
        }
        obj[h] = reportImageMarker(type, i + 2, j + 1, obj);
      } else if (typeof value === 'string' && value.indexOf('data:image/') === 0) {
        obj[h] = reportImageMarker(type, i + 2, j + 1, obj);
      }
    });
    rows.push(obj);
  });
  return { status: 'ok', type: type, sheet: SHEET_NAMES[type], headers: headers, rows: rows, version: SCRIPT_VERSION, light: true };
}

function readReportImages(params, type) {
  var bad = keyProblem(params.token);
  if (bad) return bad;
  if (!type || !SHEET_NAMES[type] || isIca30Type(type)) return { status: 'error', message: 'Unknown report type.' };
  var refs;
  try { refs = JSON.parse(String(params.images || '[]')); } catch (e) { refs = null; }
  if (!Array.isArray(refs) || refs.length > 30) return { status: 'error', message: 'Invalid photo request.' };
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAMES[type]);
  if (!sheet || sheet.getLastRow() < 2) return { status: 'error', message: 'Report records are no longer in the Sheet. Load records again.' };
  var lastRow = sheet.getLastRow(), lastCol = sheet.getLastColumn();
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h); });
  var tz = Session.getScriptTimeZone();
  var idCol = headers.indexOf('Record ID'), tsCol = headers.indexOf('Timestamp');

  var parsed = [];
  for (var i = 0; i < refs.length; i++) {
    var marker = String(refs[i] || '');
    var m = marker.match(/^kinagin-image:([a-z0-9]+):(\d+):(\d+):(.*)$/);
    var row = m ? Number(m[2]) : 0, col = m ? Number(m[3]) : 0;
    if (!m || m[1] !== type || row < 2 || row > lastRow || col < 1 || col > lastCol || !reportImageHeader(headers[col - 1])) {
      return { status: 'error', code: 'changed', message: 'The report changed. Load records again.' };
    }
    parsed.push({ marker: marker, row: row, col: col });
  }

  // Read only the identity columns, and group nearby image cells into one read.
  var identities = {};
  [idCol, tsCol].forEach(function (c) {
    if (c >= 0) identities[c] = sheet.getRange(2, c + 1, lastRow - 1, 1).getValues();
  });

  var images = [], remaining = [], size = 0, cache = {};
  for (var k = 0; k < parsed.length; k++) {
    var p = parsed[k];
    if (size >= 1800000) { remaining.push(p.marker); continue; }
    var identity = {};
    if (idCol >= 0) identity['Record ID'] = formatCell(identities[idCol][p.row - 2][0], 'Record ID', tz);
    if (!identity['Record ID'] && tsCol >= 0) identity['Timestamp'] = formatCell(identities[tsCol][p.row - 2][0], 'Timestamp', tz);
    if (reportImageMarker(type, p.row, p.col, identity) !== p.marker) {
      return { status: 'error', code: 'changed', message: 'The report changed. Load records again.' };
    }
    var key = p.row + ':' + p.col;
    if (!Object.prototype.hasOwnProperty.call(cache, key)) {
      var count = 1;
      // Batch a short run from the same column.
      while (count < 4 && parsed.some(function (q) { return q.col === p.col && q.row === p.row + count; })) count++;
      var chunk = sheet.getRange(p.row, p.col, count, 1).getValues();
      chunk.forEach(function (cell, n) { cache[(p.row + n) + ':' + p.col] = String(cell[0] || ''); });
    }
    var value = cache[key];
    images.push({ ref: p.marker, value: value });
    size += value.length;
  }
  return { status: 'ok', type: type, images: images, remaining: remaining, version: SCRIPT_VERSION };
}

function doGet(e) {
  try {
    var params = (e && e.parameter) ? e.parameter : {};
    var type = String(params.type || '').toLowerCase();
    var callback = params.callback || '';

    var expected = PropertiesService.getScriptProperties().getProperty('KINAGIN_TOKEN');
    var result;
    var icaRead = (params.action === 'ica30lots' || isIca30Type(type)) ? ica30Get(params) : null;
    if (icaRead) {
      result = icaRead;
    } else if (params.action === 'users') {
      var badUsersKey = keyProblem(params.token);
      if (badUsersKey) {
        result = badUsersKey;
      } else {
        var usersSs = SpreadsheetApp.getActiveSpreadsheet();
        result = { status: 'ok', version: SCRIPT_VERSION, salt: getPinSalt(), users: usersForPhone(usersSs) };
      }
    } else if (params.action === 'employees') {
      var badEmpKey = keyProblem(params.token);
      if (badEmpKey) {
        result = badEmpKey;
      } else {
        var empSs = SpreadsheetApp.getActiveSpreadsheet();
        result = { status: 'ok', version: SCRIPT_VERSION, employees: readEmployees(empSs) };
      }
    } else if (params.action === 'assets' || params.action === 'schedule') {
      var badAssetKey = keyProblem(params.token);
      if (badAssetKey) {
        result = badAssetKey;
      } else {
        var assetSs = SpreadsheetApp.getActiveSpreadsheet();
        result = { status: 'ok', version: SCRIPT_VERSION, today: todayYmd(), assets: readAssets(assetSs),
          schedule: readSchedule(assetSs), settings: readServiceSettings(assetSs), readings: readReadings(assetSs) };
      }
    } else if (params.action === 'lastmeter') {
      var badMeterKey = keyProblem(params.token);
      if (badMeterKey) {
        result = badMeterKey;
      } else {
        var meterSs = SpreadsheetApp.getActiveSpreadsheet();
        result = { status: 'ok', version: SCRIPT_VERSION, diesel: lastDieselMeter(meterSs), petrol: lastMeterFor(meterSs, 'petrol'),
          meterStart: { diesel: meterStart(meterSs, 'diesel'), petrol: meterStart(meterSs, 'petrol') }, stock: stockForPhone(meterSs) };
      }
    } else if (params.action === 'faults') {
      var badFaultKey = keyProblem(params.token);
      if (badFaultKey) {
        result = badFaultKey;
      } else {
        var faultData = faultsForPhone(SpreadsheetApp.getActiveSpreadsheet());
        result = { status: 'ok', version: SCRIPT_VERSION, today: todayYmd(), faults: faultData.faults, fixedIds: faultData.fixedIds };
      }
    } else if (params.action === 'chemicals') {
      var badChemKey = keyProblem(params.token);
      if (badChemKey) {
        result = badChemKey;
      } else {
        result = { status: 'ok', version: SCRIPT_VERSION, chemicals: readChemicals(SpreadsheetApp.getActiveSpreadsheet()) };
      }
    } else if (params.ping) {
      // Open on purpose (no data): lets a phone check the address and the script version.
      result = { status: 'ok', version: SCRIPT_VERSION, lightReports: true, dedupe: true, tokenRequired: true, keyConfigured: !!expected, pinUsers: true, employees: true, assets: true, servicing: true, chemicals: true, readings: true, lastMeter: true, petrolMeter: true, fuelStock: true };
    } else if (params.action === 'reportImages') {
      result = readReportImages(params, type);
    } else if (!type || !SHEET_NAMES[type]) {
      result = { status: 'ok', message: 'Kinagin Farm Forms endpoint is running', version: SCRIPT_VERSION };
    } else if (keyProblem(params.token)) {
      result = keyProblem(params.token);
    } else {
      var ss = SpreadsheetApp.getActiveSpreadsheet();
      var sheet = ss.getSheetByName(SHEET_NAMES[type]);
      if (!sheet || sheet.getLastRow() < 2) {
        result = { status: 'ok', type: type, sheet: SHEET_NAMES[type], headers: [], rows: [] };
      } else if (params.lite === '1' && !isIca30Type(type)) {
        result = readLightReport(ss, sheet, type);
      } else {
        var values = sheet.getDataRange().getValues();
        var headers = values[0].map(function (h) { return String(h); });
        var tz = Session.getScriptTimeZone();
        var rows = values.slice(1).filter(function (r) {
          return r.some(function (cell) { return cell !== '' && cell !== null; });
        }).map(function (r) {
          var obj = {};
          headers.forEach(function (h, i) { obj[h] = formatCell(r[i], h, tz); });
          return obj;
        });
        result = { status: 'ok', type: type, sheet: SHEET_NAMES[type], headers: headers, rows: rows, version: SCRIPT_VERSION };
      }
    }

    if (params.ping && result && result.status === 'ok' && result.dedupe) { result.ica30 = true; result.visitorSignature = true; result.trainingSessions = true; result.prestart = true; result.faults = true; }
    var text = JSON.stringify(result);
    if (callback && /^[A-Za-z0-9_]+$/.test(callback)) {
      return ContentService.createTextOutput(callback + '(' + text + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
    }
    return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return jsonOut({ status: 'error', message: err.toString() });
  }
}


// ---- Version 11: ICA-30 (Hard Condition of Avocados) – grower declaration and registers ----
// Three PIN-locked forms. Only people with ICA-30 access in the Users tab can submit them or read them back:
//   'ICA-30 Access' column (added at the end of the Users tab): Y = access, N = no access,
//   blank = admins have access, workers do not.
// Each form saves to its own tab, laid out as an audit-ready register. The check columns
// ('Register Check', 'Declaration Check') are orange when they do not start with "OK".
var ICA30_TYPES = ['growerdec', 'ica30harvest', 'ica30training'];
var ICA30_ACCESS_HEADING = 'ICA-30 Access';
var ICA30_SHEETS = {
  growerdec: 'Grower Declarations',
  ica30harvest: 'ICA-30 Harvest & Storage Register',
  ica30training: 'ICA-30 Picker Training Register'
};
var ICA30_CHECK = { growerdec: 'Declaration Check', ica30harvest: 'Register Check', training: 'Training Check' };
var ICA30_FIELDS = {
  // Grower Declaration (ICA-30 grower declaration, FM064 Rev 0) – one row per declaration / delivery docket
  growerdec: [['Docket Number', 'docketNo'], ['Authorised Signatory (Full Printed Name)', 'signatoryName'],
    ['Authorised Signatory Of (Grower Business)', 'growerBusiness'], ['Grower IP No', 'growerIp'],
    ['Delivered To (Business Name)', 'packerName'], ['Packer IP No', 'packerIp'], ['Delivered On (Date)', 'deliveryDate'],
    ['Harvested by a business holding current ICA-30 Part A accreditation', 'stmtAccredited'],
    ['Inspected at harvest, verified hard and stored in secure conditions within 24 hours', 'stmtInspected'],
    ['Date of Harvest', 'harvestDates'], ['Cultivar', 'cultivars'], ['Block Reference Code or Number', 'blockRefs'],
    ['Harvest Container Identification Number/s', 'containerIds'], ['Number and Type of Harvest Containers', 'containerCounts'],
    ['Description of Storage Conditions', 'storageConditions'], ['Harvest Register Lots', 'lotRefs'], ['Identity Lines', 'linesText'],
    ['Additional Comments (non-conformance at grading and packing)', 'comments'],
    ['Authorised to Sign – Information True and Correct', 'stmtAuthorised'], ['Signature', 'signature'], ['Signature Date', 'signDate'],
    ['Declaration Check', 'declCheck']],
  // Harvest and Storage Register – one row per harvest lot
  ica30harvest: [['Business Name', 'businessName'], ['Business IP No', 'businessIp'], ['Lot Reference', 'lotRef'],
    ['Source Block Reference', 'blockRef'], ['Cultivar', 'cultivar'], ['Harvest Date', 'harvestDate'], ['Harvest Finish Time', 'harvestTime'],
    ['Harvest Container ID Numbers', 'containerIds'], ['Number of Containers', 'containerCount'], ['Container Type', 'containerType'],
    ['Harvest Supervisor', 'supervisor'], ['Harvest Inspection Done', 'inspectionDone'], ['Inspected By', 'inspectedBy'],
    ['Inspection Result', 'inspectionResult'], ['Non-conforming Fruit Disposal', 'disposal'],
    ['Date Into Secure Storage', 'storageDate'], ['Time Into Secure Storage', 'storageTime'], ['Hours Harvest to Storage', 'hoursToStorage'],
    ['Storage Location / Description', 'storageDescription'], ['Register Check', 'registerCheck']],
  // Picker Training Register – one row per employee per training
  ica30training: [['Session ID', 'sessionId'], ['Business Name', 'businessName'], ['Business IP No', 'businessIp'],
    ['Training Date', 'trainingDate'], ['Training Type', 'trainingType'], ['Topics Covered', 'topicList'], ['Other Topic', 'topicOther'], ['Training Details', 'trainingDetails'],
    ['Certification Controller (Trainer)', 'controllerName'], ['Certification Controller Signature', 'controllerSignature'],
    ['Attendee No', 'attendeeNo'], ['Attendees In Session', 'attendeeCount'], ['Employee Name', 'employeeName'], ['Employee Signature', 'employeeSignature']]
};
// Plug the forms into the shared tables (kept here so this feature stays in one place).
// Visitor Sign-in (version 11): phone, where the visitor has come from (biosecurity) and a signature are compulsory.
V5_FIELDS.visitor = (V5_FIELDS.visitor || []).concat([['Phone', 'phone'], ['Where Have You Come From (Town / Last Property Visited)', 'cameFrom'],
  ['Where Are You Going On The Farm', 'goingTo'],
  ['Visitor Signature', 'visitorSignature']]);
ICA30_TYPES.forEach(function (t) {
  SHEET_NAMES[t] = ICA30_SHEETS[t];
  if (LOCKED_TYPES.indexOf(t) === -1) LOCKED_TYPES.push(t);
  if (V5_NEW_TYPES.indexOf(t) === -1) V5_NEW_TYPES.push(t);
  V5_FIELDS[t] = ICA30_FIELDS[t];
});

function isIca30Type(type) { return ICA30_TYPES.indexOf(String(type)) !== -1; }

/** ICA-30 access from the Users tab cell + role. */
function ica30AccessFrom(cell, role) {
  var t = String(cell === null || cell === undefined ? '' : cell).trim().toLowerCase();
  if (/^(y|yes|true|1|x)$/.test(t)) return true;
  if (/^(n|no|false|0)$/.test(t)) return false;
  return role === 'admin';
}

/** Adds the 'ICA-30 Access' heading at the end of the Users tab when it is missing. */
function ensureIca30AccessColumn(ss) {
  var sheet = ensureUsersSheet(ss);
  var w = Math.max(sheet.getLastColumn(), USERS_HEADERS.length);
  var headers = sheet.getRange(1, 1, 1, w).getValues()[0].map(function (h) { return String(h).trim(); });
  if (headers.indexOf(ICA30_ACCESS_HEADING) !== -1) return headers.indexOf(ICA30_ACCESS_HEADING) + 1;
  var col = headers.length + 1;
  for (var i = headers.length - 1; i >= 0 && !headers[i]; i--) col = i + 1;
  sheet.getRange(1, col, 1, 1).setValues([[ICA30_ACCESS_HEADING]]);
  try { sheet.getRange(1, col, 1, 1).setFontWeight('bold'); } catch (e) {}
  return col;
}

function ica30Num(v) { var n = parseFloat(String(v === undefined || v === null ? '' : v).replace(/[^0-9.\-]/g, '')); return isNaN(n) ? null : n; }

/** Hours between harvest (date + finish time) and going into secure storage; null when something is missing. */
function ica30Hours(hDate, hTime, sDate, sTime) {
  var p = function (d, t) {
    var m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    var tm = String(t || '').match(/^(\d{1,2}):(\d{2})/);
    if (!m || !tm) return null;
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +tm[1], +tm[2]);
  };
  var a = p(hDate, hTime), b = p(sDate, sTime);
  if (a === null || b === null) return null;
  return Math.round((b - a) / 36e5 * 10) / 10;
}

/** 'OK – …' or the problems found, for the Harvest and Storage Register. */
function ica30RegisterCheck(d) {
  var issues = [];
  var hours = ica30Hours(d.harvestDate, d.harvestTime, d.storageDate, d.storageTime);
  if (hours === null) issues.push('Harvest or storage date/time missing – 24 h rule not checked');
  else if (hours < 0) issues.push('Storage time is before the harvest time (' + hours + ' h)');
  else if (hours > 24) issues.push('OVER 24 h: ' + hours + ' h from harvest to secure storage');
  if (!/^yes/i.test(String(d.inspectionDone || ''))) issues.push('Harvest inspection not recorded as done');
  if (/non-conforming/i.test(String(d.inspectionResult || '')) && !String(d.disposal || '').trim()) issues.push('Non-conforming fruit – disposal not recorded');
  if (!issues.length) return 'OK – into secure storage ' + hours + ' h after harvest';
  return issues.join('; ');
}

/** Harvest register rows keyed by Lot Reference (lower case). */
function ica30LotsByRef(ss) {
  var sheet = ss.getSheetByName(ICA30_SHEETS.ica30harvest);
  var out = {};
  if (!sheet || sheet.getLastRow() < 2) return out;
  var values = sheet.getDataRange().getValues();
  var h = values[0].map(function (x) { return String(x); });
  values.slice(1).forEach(function (r) {
    var o = {};
    h.forEach(function (name, i) { o[name] = r[i]; });
    var ref = String(o['Lot Reference'] || '').trim().toLowerCase();
    if (ref) out[ref] = o;
  });
  return out;
}

function ica30Lines(data) {
  var lines = data.lines;
  if (typeof lines === 'string') { try { lines = JSON.parse(lines); } catch (e) { lines = []; } }
  if (!Array.isArray(lines)) lines = [];
  return lines.filter(function (l) { return l && (l.harvestDate || l.cultivar || l.blockRef || l.containerIds || l.containerCount); });
}

/** Works out the check columns and flattens the declaration's identity lines (called before the row is written). */
function ica30Prepare(ss, type, data) {
  if (type === 'ica30harvest') {
    var hrs = ica30Hours(data.harvestDate, data.harvestTime, data.storageDate, data.storageTime);
    data.hoursToStorage = hrs === null ? '' : hrs;
    data.registerCheck = ica30RegisterCheck(data);
    if (!data.date) data.date = data.harvestDate;
  }
  if (type === 'ica30training' && !data.date) data.date = data.trainingDate;
  if (type === 'growerdec') {
    var lines = ica30Lines(data);
    var col = function (k) { return lines.map(function (l) { return String(l[k] === undefined ? '' : l[k]); }).join('; '); };
    data.harvestDates = col('harvestDate'); data.cultivars = col('cultivar'); data.blockRefs = col('blockRef');
    data.containerIds = col('containerIds'); data.containerCounts = col('containerCount');
    data.storageConditions = col('storage'); data.lotRefs = col('lotRef');
    data.linesText = lines.map(function (l) {
      return [l.harvestDate, l.cultivar, 'Block ' + (l.blockRef || ''), 'Containers ' + (l.containerIds || ''), l.containerCount, l.storage]
        .concat(l.lotRef ? ['Lot ' + l.lotRef] : []).join(' | ');
    }).join('\n');
    delete data.lines;
    var issues = [];
    if (!lines.length) issues.push('No avocados listed');
    var lots = null;
    lines.forEach(function (l, i) {
      var n = 'Line ' + (i + 1);
      if (l.harvestDate && data.deliveryDate && String(l.harvestDate) > String(data.deliveryDate)) issues.push(n + ': harvest date after delivery date');
      if (!l.lotRef) { issues.push(n + ': not linked to a Harvest Register lot'); return; }
      if (!lots) lots = ica30LotsByRef(ss);
      var lot = lots[String(l.lotRef).trim().toLowerCase()];
      if (!lot) issues.push(n + ': lot ' + l.lotRef + ' not found in the Harvest & Storage Register');
      else if (String(lot['Register Check'] || '').indexOf('OK') !== 0) issues.push(n + ': lot ' + l.lotRef + ' flagged – ' + lot['Register Check']);
    });
    if (String(data.stmtAccredited) !== 'Yes' || String(data.stmtInspected) !== 'Yes' || String(data.stmtAuthorised) !== 'Yes') issues.push('Declaration statements not all ticked');
    data.declCheck = issues.length ? issues.join('; ') : 'OK – every line matches a Harvest Register lot';
    if (!data.date) data.date = data.deliveryDate;
  }
  if (type === 'visitor' && data.phone !== undefined) data.phone = String(data.phone).replace(/[^0-9+ ]/g, '').trim();
  ['controllerSignature', 'visitorSignature'].forEach(function (k) {
    if (data[k]) data[k] = storeImage(data[k], k + '-' + (data.id || Date.now()) + '.jpg');
  });
  if (isTrainingSession(type)) {
    var people = data.attendees;
    if (typeof people === 'string') { try { people = JSON.parse(people); } catch (e) { people = []; } }
    if (!Array.isArray(people)) people = [];
    people = people.filter(function (p) { return p && String(p.name || '').trim(); });
    people.forEach(function (p, i) {
      if (p.signature) p.signature = storeImage(p.signature, 'attendee-signature-' + (data.id || Date.now()) + '-' + (i + 1) + '.jpg');
    });
    data.attendees = people;
    data.attendeeCount = people.length;
    if (!data.sessionId) data.sessionId = (type === 'training' ? 'TR-' : 'TS-') + (data.id || Date.now());
  }
  if (type === 'training' && !data.date) data.date = data.trainingDate;
}

/** Rows to write for one record: a training session gives one row per attendee (same Session ID). */
function ica30RowsFor(type, data) {
  if (!isTrainingSession(type) || !Array.isArray(data.attendees) || !data.attendees.length) return [data];
  var people = data.attendees;
  return people.map(function (p, i) {
    var row = {};
    Object.keys(data).forEach(function (k) { row[k] = data[k]; });
    row.attendeeNo = i + 1;
    row.recordId = (data.recordId || ('KF-' + String(type).toUpperCase() + '-' + data.id)) + '-' + (i + 1);
    if (type === 'training') {
      row.trainee = String(p.name).trim();
      row.certificateNo = p.certNo || data.certificateNo || '';
      row.traineeSignature = p.signature || '';
      row.signOff = p.signOff || (row.trainee + ' – signed on phone');
      row.trainingCheck = trainingCheck(row);
    } else {
      row.employeeName = String(p.name).trim();
      row.employeeSignature = p.signature || '';
    }
    return row;
  });
}

/** Training Register and ICA-30 Picker Training Register: one record per session, one Sheet row per person. */
function isTrainingSession(type) { return type === 'training' || type === 'ica30training'; }

/** 'OK' or the problems found for one Training Register row (orange when it does not start with OK). */
function trainingCheck(row) {
  var issues = [];
  if (!row.traineeSignature) issues.push('No signature');
  if (/chemical users course/i.test(String(row.topic || '')) && !String(row.certificateNo || '').trim()) issues.push('Chemical users course: certificate number missing');
  if (row.expiry && row.date && String(row.expiry) < String(row.date)) issues.push('Expiry date is before the training date');
  return issues.length ? issues.join('; ') : 'OK';
}

/** Orange highlight on the check column of an ICA-30 tab (re-applied safely). */
function ica30Highlight(sheet, type) {
  var heading = ICA30_CHECK[type];
  if (!heading) return false;
  var headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0].map(function (h) { return String(h); });
  var c = headers.indexOf(heading) + 1;
  if (!c) return false;
  var letter = '';
  for (var n = c; n > 0; n = Math.floor((n - 1) / 26)) letter = String.fromCharCode(65 + ((n - 1) % 26)) + letter;
  var kept = (sheet.getConditionalFormatRules() || []).filter(function (r) {
    try { return r.getBooleanCondition().getCriteriaValues().join('').indexOf('kinaginica30check') === -1; } catch (e) { return true; }
  });
  kept.push(SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied('=AND(N("kinaginica30check")=0,LEN($' + letter + '2)>0,LEFT($' + letter + '2,2)<>"OK")')
    .setBackground('#fcd5a5').setFontColor('#7a3b00').setBold(true)
    .setRanges([sheet.getRange(2, c, Math.max(sheet.getMaxRows() - 1, 1), 1)])
    .build());
  sheet.setConditionalFormatRules(kept);
  return true;
}

/** Kinagin menu: creates the three ICA-30 tabs (headings + highlight) and the Users 'ICA-30 Access' column. */
function setupIca30Tabs(ss) {
  ss = ss || SpreadsheetApp.getActiveSpreadsheet();
  ensureIca30AccessColumn(ss);
  ICA30_TYPES.forEach(function (t) {
    var sheet = ss.getSheetByName(ICA30_SHEETS[t]) || ss.insertSheet(ICA30_SHEETS[t]);
    var wanted = getHeadersForType(t);
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(wanted);
      sheet.getRange(1, 1, 1, wanted.length).setFontWeight('bold');
      sheet.setFrozenRows(1);
    }
    try { ica30Highlight(sheet, t); } catch (e) {}
  });
  try { showMessage('ICA-30 tabs are ready. Give people access with Y in the "' + ICA30_ACCESS_HEADING + '" column of the Users tab.'); } catch (e2) {}
  return true;
}

/** Reads of ICA-30 data need the sync key AND a name + PIN hash with ICA-30 access. */
function ica30Get(params) {
  var bad = keyProblem(params.token);
  if (bad) return bad;
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var denied = checkAuth(ss, params.authName, params.authHash, 'growerdec');
  if (denied) return { status: 'error', code: 'auth', message: denied, version: SCRIPT_VERSION };
  if (params.action === 'ica30lots') {
    var lots = ica30LotsByRef(ss);
    var tz = Session.getScriptTimeZone();
    var list = Object.keys(lots).map(function (k) {
      var o = lots[k];
      var f = function (h) { return formatCell(o[h], h, tz); };
      return { lotRef: f('Lot Reference'), blockRef: f('Source Block Reference'), cultivar: f('Cultivar'), harvestDate: f('Harvest Date'),
        containerIds: f('Harvest Container ID Numbers'), containerCount: f('Number of Containers'), containerType: f('Container Type'),
        storage: f('Storage Location / Description'), registerCheck: f('Register Check') };
    });
    list.sort(function (a, b) { return String(b.harvestDate).localeCompare(String(a.harvestDate)); });
    return { status: 'ok', version: SCRIPT_VERSION, lots: list.slice(0, 200) };
  }
  return null; // ?type= reads carry on as normal once access is confirmed
}

// ---- Version 15 (Dec 2026): Machinery Pre-start and machinery faults ----
// A pre-start check is saved on 'Machinery Pre-starts' (one row per check). If any checklist item was marked Fault,
// one row is also added to 'Machinery Faults' (Status Open, orange). A Machinery Service record that ticks
// "Fixed in this service" marks those faults Fixed and clears the orange. Both tabs are made on the first save / read,
// so nothing has to be run from the menu.
var PRESTART_SHEET = 'Machinery Pre-starts';
var FAULTS_SHEET = 'Machinery Faults';
var PRESTART_HEADERS = ['Timestamp', 'Date', 'Asset ID', 'Machine', 'Operator', 'Odometer (km)', 'Engine Hours', 'Status',
  'Fault Items', 'Fault Description', 'Photo', 'Pre-start Check'].concat(COMMON_TAIL);
var FAULT_HEADERS = ['Fault ID', 'Status', 'Severity', 'Reported Date', 'Asset ID', 'Machine', 'Reported By', 'Fault Items',
  'Fault Description', 'Photo', 'Fixed Date', 'Fixed By', 'Repair Notes', 'Service Record ID', 'Pre-start Record ID'];
var PRESTART_ITEMS = [
  ['oil', 'Oil & coolant levels'], ['leaks', 'Fuel & hydraulic leaks'], ['tyres', 'Tyres, tracks & wheels'],
  ['brakes', 'Brakes & steering'], ['lights', 'Lights, beacons & horn'], ['guards', 'Guards, PTO & seatbelt'],
  ['attachments', 'Attachments & hitches'], ['extinguisher', 'Fire extinguisher']
];
var FAULT_REPAIR_TYPE = 'Fault repair';

function isFaultRepair(serviceType) {
  return /^fault\s*repair$/i.test(String(serviceType || '').trim());
}

function prestartFaultItems(data) {
  var items = [];
  if (data && data.checks && typeof data.checks === 'object') {
    PRESTART_ITEMS.forEach(function (it) {
      if (/^fault$/i.test(String(data.checks[it[0]] || '').trim())) items.push(it[1]);
    });
    return items;
  }
  return String((data && data.faultItems) || '').split(';').map(function (s) { return s.trim(); }).filter(String);
}

/** Works out Status ('Safe to use' / 'Minor fault' / 'Tagged out'), the Pre-start Check text and the fault, on the server. */
function prestartPrepare(data) {
  var items = prestartFaultItems(data);
  data.faultItems = items.join('; ');
  var tagged = /tagged|unsafe/i.test(String(data.operatingStatus || data.prestartStatus || ''));
  if (!items.length) {
    data.prestartStatus = 'Safe to use';
    data.faultDescription = '';
    data.prestartCheck = 'OK';
    data.faultId = '';
    return;
  }
  data.prestartStatus = tagged ? 'Tagged out' : 'Minor fault';
  data.prestartCheck = (tagged ? 'TAGGED OUT' : 'Fault') + ': ' + items.join('; ') +
    (String(data.faultDescription || '').trim() ? ' – ' + String(data.faultDescription).trim() : '');
  var id = String(data.faultId || '').trim();
  if (!/^FLT-\d{8}-[0-9A-Z]{5,8}$/.test(id)) {
    var ymd = (svcYmd(data.date) || todayYmd()).replace(/-/g, '');
    id = 'FLT-' + ymd + '-' + Utilities.getUuid().replace(/-/g, '').slice(0, 5).toUpperCase();
  }
  data.faultId = id;
}

function ensurePrestartSheet(ss) { return ensureHeadedSheet(ss, PRESTART_SHEET, PRESTART_HEADERS); }
function ensureFaultsSheet(ss) {
  var sheet = ensureHeadedSheet(ss, FAULTS_SHEET, FAULT_HEADERS);
  try { highlightFaults(sheet); } catch (e) {}
  return sheet;
}

function faultColLetter(c) {
  var letter = '';
  for (var n = c; n > 0; n = Math.floor((n - 1) / 26)) letter = String.fromCharCode(65 + ((n - 1) % 26)) + letter;
  return letter;
}

/** Orange on every Open fault row (whole row). Fixed rows no longer match, so the orange clears by itself. */
function highlightFaults(sheet) {
  var headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0].map(function (h) { return String(h); });
  var c = headers.indexOf('Status') + 1;
  if (!c) return false;
  var letter = faultColLetter(c);
  var kept = (sheet.getConditionalFormatRules() || []).filter(function (r) {
    try { return r.getBooleanCondition().getCriteriaValues().join('').indexOf('kinaginfaultopen') === -1; } catch (e) { return true; }
  });
  kept.push(SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied('=AND(N("kinaginfaultopen")=0,$' + letter + '2="Open")')
    .setBackground('#fcd5a5').setFontColor('#7a3b00')
    .setRanges([sheet.getRange(2, 1, Math.max(sheet.getMaxRows() - 1, 1), headers.length)])
    .build());
  sheet.setConditionalFormatRules(kept);
  return true;
}

/** Orange on the Pre-start Check cell when the check found a fault or a tag-out. */
function highlightPrestart(sheet) {
  var headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0].map(function (h) { return String(h); });
  var c = headers.indexOf('Pre-start Check') + 1;
  if (!c) return false;
  var letter = faultColLetter(c);
  var kept = (sheet.getConditionalFormatRules() || []).filter(function (r) {
    try { return r.getBooleanCondition().getCriteriaValues().join('').indexOf('kinaginprestartcheck') === -1; } catch (e) { return true; }
  });
  kept.push(SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied('=AND(N("kinaginprestartcheck")=0,LEN($' + letter + '2)>0,LEFT($' + letter + '2,2)<>"OK")')
    .setBackground('#fcd5a5').setFontColor('#7a3b00').setBold(true)
    .setRanges([sheet.getRange(2, c, Math.max(sheet.getMaxRows() - 1, 1), 1)])
    .build());
  sheet.setConditionalFormatRules(kept);
  return true;
}

function faultRowObject(headers, row, tz) {
  var obj = {};
  headers.forEach(function (h, i) { obj[h] = formatCell(row[i], h, tz); });
  return obj;
}

/** Adds the fault of a pre-start to Machinery Faults (once per Fault ID). */
function addFaultFromPrestart(ss, data) {
  if (!data.faultId) return null;
  var sheet = ensureFaultsSheet(ss);
  var headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0].map(function (h) { return String(h); });
  if (sheet.getLastRow() > 1) {
    var ids = sheet.getRange(2, headers.indexOf('Fault ID') + 1, sheet.getLastRow() - 1, 1).getValues();
    if (ids.some(function (r) { return String(r[0]).trim() === data.faultId; })) return { faultId: data.faultId, duplicate: true };
  }
  var values = {
    'Fault ID': data.faultId, 'Status': 'Open', 'Severity': data.prestartStatus === 'Tagged out' ? 'Tagged out' : 'Minor fault',
    'Reported Date': svcYmd(data.date) || todayYmd(), 'Asset ID': data.assetId || '', 'Machine': data.assetName || data.equipment || '',
    'Reported By': data.operator || data.completedBy || '', 'Fault Items': data.faultItems || '', 'Fault Description': data.faultDescription || '',
    'Photo': data.photo || '', 'Pre-start Record ID': data.recordId || (data.id ? 'KF-PRESTART-' + data.id : '')
  };
  sheet.appendRow(headers.map(function (h) { return cellSafe(values[h] !== undefined ? values[h] : ''); }));
  return { faultId: data.faultId, added: true };
}

/** Marks the ticked faults of a Machinery Service record as Fixed. Unticked faults stay Open. */
function fixFaultsFromService(ss, data) {
  var ids = data.fixedFaultIds;
  if (typeof ids === 'string') ids = ids.split(/[;,]/);
  if (!Array.isArray(ids)) return { fixed: 0 };
  ids = ids.map(function (x) { return String(x || '').trim(); }).filter(String);
  if (!ids.length) return { fixed: 0 };
  var sheet = ensureFaultsSheet(ss);
  if (sheet.getLastRow() < 2) return { fixed: 0, missing: ids };
  var headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0].map(function (h) { return String(h); });
  var col = function (h) { return headers.indexOf(h) + 1; };
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues();
  var assetKey = String(data.assetId || '').trim().toLowerCase();
  var fixed = [], skipped = [];
  values.forEach(function (row, i) {
    var id = String(row[col('Fault ID') - 1]).trim();
    if (ids.indexOf(id) === -1) return;
    var rowAsset = String(row[col('Asset ID') - 1]).trim().toLowerCase();
    if (assetKey && rowAsset && rowAsset !== assetKey) { skipped.push(id); return; }
    if (String(row[col('Status') - 1]).trim() === 'Fixed') { skipped.push(id); return; }
    var rowNo = i + 2;
    setCell(sheet, rowNo, headers, 'Status', 'Fixed');
    setCell(sheet, rowNo, headers, 'Fixed Date', svcYmd(data.date) || todayYmd());
    setCell(sheet, rowNo, headers, 'Fixed By', data.doneBy || data.completedBy || '');
    setCell(sheet, rowNo, headers, 'Repair Notes', data.workDone || '');
    setCell(sheet, rowNo, headers, 'Service Record ID', data.recordId || (data.id ? 'KF-SERVICE-' + data.id : ''));
    fixed.push(id);
  });
  var missing = ids.filter(function (id) { return fixed.indexOf(id) === -1 && skipped.indexOf(id) === -1; });
  return { fixed: fixed.length, fixedIds: fixed, missing: missing, skipped: skipped };
}

/** GET ?action=faults: every Open fault (plus the ids of Fixed ones, so phones can drop faults fixed elsewhere). */
function faultsForPhone(ss) {
  var open = [], fixed = [];
  var sheet = ensureFaultsSheet(ss);
  if (sheet.getLastRow() < 2) return { faults: open, fixedIds: fixed };
  var values = sheet.getDataRange().getValues();
  var headers = values[0].map(function (h) { return String(h); });
  var tz = Session.getScriptTimeZone();
  values.slice(1).forEach(function (row) {
    var o = faultRowObject(headers, row, tz);
    var id = String(o['Fault ID'] || '').trim();
    if (!id) return;
    var status = String(o['Status'] || '').trim();
    if (/^fixed$/i.test(status)) { fixed.push(id); return; }
    open.push({
      faultId: id, status: status || 'Open', severity: String(o['Severity'] || ''), reportedDate: svcYmd(o['Reported Date']) || String(o['Reported Date'] || ''),
      assetId: String(o['Asset ID'] || ''), machine: String(o['Machine'] || ''), reportedBy: String(o['Reported By'] || ''),
      faultItems: String(o['Fault Items'] || ''), description: String(o['Fault Description'] || ''), photo: String(o['Photo'] || '')
    });
  });
  return { faults: open, fixedIds: fixed };
}
