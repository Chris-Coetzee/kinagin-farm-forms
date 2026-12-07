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
 * After pasting this code: Deploy > Manage deployments > Edit (pencil) >
 * Version: New version > Deploy. Keep the same deployment so the URL does not change.
 */

var SCRIPT_VERSION = 5;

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
  'compost': 'Compost Treatment'
};

// Forms that need an active admin's name + PIN. Keep in step with LOCKED_FORMS in index.html.
// (These are the form types, not the tab names.)
// Maintenance & Cleaning is open (no PIN) so workers can record slashing / mowing themselves (Dec 2026).
var LOCKED_TYPES = ['chemical', 'calibration', 'car', 'training', 'chemauth', 'complaint'];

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
  training: [['Trainee Sign-off', 'signOff']],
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
      var denied = checkAuth(ss, data.authName, authHash);
      if (denied) return jsonOut({ status: 'error', code: 'auth', message: denied, id: data.id, version: SCRIPT_VERSION });
    } else {
      delete data.authName;
    }

    if (data.photo) data.photo = storeImage(data.photo, type + '-' + (data.id || Date.now()) + '.jpg');
    if (data.signature) data.signature = storeImage(data.signature, 'signature-' + (data.id || Date.now()) + '.jpg');

    var sheetName = SHEET_NAMES[type] || 'Other';
    var sheet = ss.getSheetByName(sheetName);
    if (!sheet) sheet = ss.insertSheet(sheetName);

    var wanted = getHeadersForType(type);
    var headers;
    if (sheet.getLastRow() === 0) {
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
      }
    }

    var valuesByHeader = buildValueMap(data, type);
    var row = headers.map(function (h) {
      return cellSafe(valuesByHeader[h] !== undefined ? valuesByHeader[h] : '');
    });
    sheet.appendRow(row);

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

    return jsonOut({ status: 'ok', sheet: sheetName, id: data.id, version: SCRIPT_VERSION });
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
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 4).getValues();
  var users = [];
  values.forEach(function (r) {
    var name = String(r[0] === null || r[0] === undefined ? '' : r[0]).trim();
    var pin = (r[1] === null || r[1] === undefined) ? '' : String(r[1]).trim();
    if (typeof r[1] === 'number' && pin.length < 4) pin = ('0000' + pin).slice(-4); // 0123 typed into a number cell
    if (!name || !/^\d{4,8}$/.test(pin)) return;
    var role = String(r[2] || '').trim().toLowerCase() === 'admin' ? 'admin' : 'worker';
    var activeText = String(r[3] === null || r[3] === undefined ? '' : r[3]).trim().toLowerCase();
    if (['no', 'n', 'false', '0', 'inactive'].indexOf(activeText) !== -1) return; // blank counts as active
    users.push({ name: name, pin: pin, role: role });
  });
  return users;
}

/** What phones download: no PINs, only salted hashes. */
function usersForPhone(ss) {
  var salt = getPinSalt();
  return readUsers(ss).map(function (u) {
    return { name: u.name, role: u.role, hash: hashPin(salt, u.name, u.pin) };
  });
}

/** Returns '' when authName + authHash belong to an active admin, otherwise the reason for refusing. */
function checkAuth(ss, authName, authHash) {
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

function doGet(e) {
  try {
    var params = (e && e.parameter) ? e.parameter : {};
    var type = String(params.type || '').toLowerCase();
    var callback = params.callback || '';

    var expected = PropertiesService.getScriptProperties().getProperty('KINAGIN_TOKEN');
    var result;
    if (params.action === 'users') {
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
    } else if (params.ping) {
      // Open on purpose (no data): lets a phone check the address and the script version.
      result = { status: 'ok', version: SCRIPT_VERSION, dedupe: true, tokenRequired: true, keyConfigured: !!expected, pinUsers: true, employees: true };
    } else if (!type || !SHEET_NAMES[type]) {
      result = { status: 'ok', message: 'Kinagin Farm Forms endpoint is running', version: SCRIPT_VERSION };
    } else if (keyProblem(params.token)) {
      result = keyProblem(params.token);
    } else {
      var ss = SpreadsheetApp.getActiveSpreadsheet();
      var sheet = ss.getSheetByName(SHEET_NAMES[type]);
      if (!sheet || sheet.getLastRow() < 2) {
        result = { status: 'ok', type: type, sheet: SHEET_NAMES[type], headers: [], rows: [] };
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

    var text = JSON.stringify(result);
    if (callback && /^[A-Za-z0-9_]+$/.test(callback)) {
      return ContentService.createTextOutput(callback + '(' + text + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
    }
    return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return jsonOut({ status: 'error', message: err.toString() });
  }
}
