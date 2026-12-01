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
 *  - optional sync key: set a Script Property called KINAGIN_TOKEN and enter the same
 *    key under Cloud Sync Settings on each phone (leave it unset to allow any phone)
 *
 * After pasting this code: Deploy > Manage deployments > Edit (pencil) >
 * Version: New version > Deploy. Keep the same deployment so the URL does not change.
 */

var SCRIPT_VERSION = 2;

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
  'visitor': 'Visitor Log'
};

// Added to the end of every tab
var COMMON_TAIL = ['Record ID', 'Completed By', 'Business', 'Form Version', 'Saved On Phone'];

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    var data = JSON.parse(e.postData.contents);

    var expected = PropertiesService.getScriptProperties().getProperty('KINAGIN_TOKEN');
    if (expected && String(data.token || '') !== String(expected)) {
      return jsonOut({ status: 'error', message: 'Sync key does not match. Check Cloud Sync Settings on the phone.' });
    }
    delete data.token;
    // Phone-only sync bookkeeping is not stored
    ['syncStatus', 'syncAttempts', 'lastAttempt', 'syncError', 'syncedAt'].forEach(function (k) { delete data[k]; });

    locked = lock.tryLock(25000);
    if (!locked) return jsonOut({ status: 'error', message: 'Sheet busy, will retry' });

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var type = String(data.type || 'Unknown').toLowerCase();

    if (data.id !== undefined && data.id !== null && data.id !== '' && isDuplicate(ss, data.id)) {
      return jsonOut({ status: 'duplicate', id: data.id, version: SCRIPT_VERSION });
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
      return ['Timestamp', 'Type', 'Data'].concat(COMMON_TAIL);
  }
  return base.concat(COMMON_TAIL);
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
    'Saved On Phone': d('savedOnPhone')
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
      add({ 'Type': type, 'Data': JSON.stringify(data) });
  }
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
    if (params.ping) {
      result = { status: 'ok', version: SCRIPT_VERSION, dedupe: true, tokenRequired: !!expected };
    } else if (!type || !SHEET_NAMES[type]) {
      result = { status: 'ok', message: 'Kinagin Farm Forms endpoint is running', version: SCRIPT_VERSION };
    } else if (expected && String(params.token || '') !== String(expected)) {
      result = { status: 'error', message: 'Sync key does not match.' };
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
