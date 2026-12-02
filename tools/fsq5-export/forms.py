"""Which Sheet tab fills which official FSQ5 form, and how.

Each TABLE form lists the template, the body rows of its table and a function
that turns one Sheet row into {column letter: value}. RECORD forms (one file
or page per CAR, complaint, compost batch or packing session) list cell
addresses instead. Edit this file when a template version changes.

Rules followed everywhere:
  * values come only from the Sheet; nothing is invented. A blank stays blank.
  * the only derived values are the ones the app itself works out the same way:
    earliest harvest date = spray date + withholding period, and the
    fertiliser EHD = application date + exclusion period.
  * signature columns get the name + time sign-off recorded on the phone
    ("Wayne Taylor – confirmed on phone 2026-12-02 06:31"), never a made-up one.
"""
import datetime as dt
import re

# Sheet tab -> app record type (must match SHEET_NAMES in GoogleAppsScript.js)
TAB_TYPES = {
    'Spray Records': 'spray', 'Insect Reports': 'insect', 'Irrigation': 'irrigation',
    'Fertigation': 'fertigation', 'Harvesting': 'harvest', 'Diesel & Petrol': 'fuel',
    'Chemical Stock': 'chemical', 'Calibration': 'calibration',
    'Maintenance & Cleaning': 'maintenance', 'Corrective Actions': 'car',
    'Training Register': 'training', 'Visitor Log': 'visitor',
    'Chemical Authorisation': 'chemauth', 'Bait Stations': 'bait', 'Pest Sightings': 'pestsighting',
    'Complaints': 'complaint', 'Packing Record': 'packing', 'Process Monitoring': 'process',
    'Compost Treatment': 'compost',
}
# Tabs the exporter must never read (PINs / personal lists)
NEVER_READ = {'Users', 'Employees'}


# ---------- value helpers ----------
def blank(v):
    return v is None or (isinstance(v, str) and not v.strip())


def g(r, *keys):
    """First non-blank value among Sheet headings / app field names."""
    for k in keys:
        v = r.get(k)
        if not blank(v):
            return v
    return ''


def as_date(v):
    """date or None from a Sheet value (datetime, 'YYYY-MM-DD', ISO timestamp)."""
    if isinstance(v, dt.datetime):
        return v.date()
    if isinstance(v, dt.date):
        return v
    m = re.match(r'\s*(\d{4})-(\d{2})-(\d{2})', str(v or ''))
    if m:
        return dt.date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    m = re.match(r'\s*(\d{1,2})/(\d{1,2})/(\d{4})', str(v or ''))
    if m:
        return dt.date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
    return None


def d(v):
    """Australian date text, or the original text when it is not a date."""
    x = as_date(v)
    return x.strftime('%d/%m/%Y') if x else txt(v)


def t(v):
    if isinstance(v, dt.time):
        return v.strftime('%H:%M')
    if isinstance(v, dt.datetime):
        return v.strftime('%H:%M')
    m = re.match(r'\s*(\d{1,2}):(\d{2})', str(v or ''))
    return '%02d:%s' % (int(m.group(1)), m.group(2)) if m else txt(v)


def txt(v):
    if blank(v):
        return ''
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    if isinstance(v, (dt.datetime, dt.date)):
        return d(v)
    return str(v).strip()


def join(*parts, sep=' '):
    return sep.join(p for p in (txt(x) for x in parts) if p)


def num(v):
    m = re.search(r'-?\d+(?:\.\d+)?', str(v if v is not None else ''))
    return float(m.group(0)) if m else None


def row_date(r):
    return as_date(g(r, 'Date', 'date', 'Packing Date', 'Date Raised', 'Timestamp', 'timestamp'))


# ---------- derived values (same rules as the app) ----------
def spray_ehd(r):
    ehd = as_date(g(r, 'Earliest Harvest Date', 'ehd'))
    if ehd:
        return ehd
    day = as_date(g(r, 'Date', 'date'))
    whps = [num(x) for x in re.split(r'[;,]', txt(g(r, 'Withholding Periods', 'whp', 'WHP/EHD')))]
    whps = [w for w in whps if w is not None]
    if day and whps:
        return day + dt.timedelta(days=int(max(whps)))
    return None


def blocks_of(v):
    return [re.sub(r'[^a-z0-9]', '', b.lower()) for b in txt(v).split(',') if b.strip()]


# ---------- per-row column functions ----------
def spray_cols(r, ctx):
    products = [p.strip() for p in txt(g(r, 'Products', 'Product', 'product')).split(';') if p.strip()]
    batches = [b.strip() for b in txt(g(r, 'Batches', 'Batch', 'batch')).split(';') if b.strip()]
    if batches and len(batches) == len(products):
        prod = '; '.join('%s (batch %s)' % (p, b) for p, b in zip(products, batches))
    else:
        prod = join('; '.join(products), ('(batch ' + '; '.join(batches) + ')') if batches else '')
    whp = txt(g(r, 'Withholding Periods', 'whp', 'WHP/EHD'))
    ehd = spray_ehd(r)
    whp_ehd = join(('WHP ' + whp + (' d' if re.fullmatch(r'[\d.;\s]+', whp) else '')) if whp else '',
                   ('EHD ' + ehd.strftime('%d/%m/%Y')) if ehd else '', sep=' / ')
    vol = txt(g(r, 'Total Volume (L)', 'totalVolume'))
    qty = (vol + ' L total') if vol else txt(g(r, 'Quantity', 'quantity'))
    wind = txt(g(r, 'Wind', 'wind'))
    if not wind:
        sp = txt(g(r, 'Wind Speed', 'windSpeed'))
        wind = join((sp + ' km/h') if sp and sp[0].isdigit() else sp, g(r, 'Wind Direction', 'windDirection'))
    return {
        'A': d(g(r, 'Date', 'date')), 'B': t(g(r, 'Start Time', 'startTime')), 'C': t(g(r, 'Finish Time', 'finishTime')),
        'D': txt(g(r, 'Block', 'block')), 'E': txt(g(r, 'Crop', 'crop')), 'F': prod, 'G': whp_ehd,
        'H': txt(g(r, 'Target Pests', 'Target', 'target')),
        'I': join(g(r, 'Rates', 'Rate', 'rate'), qty, sep='; '),
        'J': txt(g(r, 'Sprayer', 'Equipment', 'equipment')), 'K': wind,
        'L': txt(g(r, 'Applicator', 'applicator')), 'M': txt(g(r, 'Operator Sign-off', 'signOff')),
    }


def chem_inventory_rows(r):
    mv = txt(g(r, 'Movement', 'movement')).lower()
    return mv.startswith('received') or mv.startswith('disposed')


def chem_inventory_cols(r, ctx):
    mv = txt(g(r, 'Movement', 'movement')).lower()
    qty = join(g(r, 'Quantity', 'quantity'), g(r, 'Unit', 'unit'))
    size = txt(g(r, 'Container Size', 'containerSize'))
    permit = join(g(r, 'Permit No.', 'permitNo'), ('exp. ' + d(g(r, 'Permit Expiry', 'permitExpiry'))) if g(r, 'Permit Expiry', 'permitExpiry') else '', sep=', ')
    who = txt(g(r, 'Completed By', 'completedBy', 'Authorised By', 'authName'))
    base = {'C': txt(g(r, 'Product', 'product')), 'D': txt(g(r, 'Batch', 'batch')),
            'E': d(g(r, 'Expiry', 'expiry')), 'F': join(qty, ('(' + size + ')') if size else ''), 'G': permit}
    if mv.startswith('received'):
        base.update({'A': d(g(r, 'Date', 'date')), 'B': txt(g(r, 'Supplier', 'supplier'))})
    else:
        base.update({'H': d(g(r, 'Date', 'date')), 'I': txt(g(r, 'Disposal Method', 'disposalMethod')), 'J': who})
    return base


def chemauth_cols(r, ctx):
    return {'A': txt(g(r, 'Authorised Person', 'authorisedPerson')), 'B': txt(g(r, 'Storage (Y/N)', 'authStorage')),
            'C': txt(g(r, 'Handling (Y/N)', 'authHandling')), 'D': txt(g(r, 'Application (Y/N)', 'authApplication')),
            'E': txt(g(r, 'Disposal (Y/N)', 'authDisposal')), 'F': txt(g(r, "Supervisor's Signature", 'supervisorSignOff')),
            'G': d(g(r, 'Date', 'date'))}


def fert_cols(r, ctx):
    rate = join(g(r, 'Rate', 'rate'), ('(' + txt(g(r, 'Quantity Applied', 'quantityApplied')) + ' applied)') if g(r, 'Quantity Applied', 'quantityApplied') else '')
    excl = txt(g(r, 'Exclusion Period (days)', 'exclusionPeriod'))
    return {'A': d(g(r, 'Date', 'date')), 'B': txt(g(r, 'Block', 'block')), 'C': txt(g(r, 'Crop', 'crop')),
            'D': join(g(r, 'Product', 'product'), ('(batch ' + txt(g(r, 'Batch', 'batch')) + ')') if g(r, 'Batch', 'batch') else ''),
            'E': (excl + ' days') if excl else '', 'F': rate, 'G': txt(g(r, 'Wind', 'wind')),
            'H': join(g(r, 'Method', 'method'), ('– ' + txt(g(r, 'Equipment', 'equipmentUsed'))) if g(r, 'Equipment', 'equipmentUsed') else ''),
            'I': txt(g(r, 'Operator', 'operator')), 'J': txt(g(r, 'Operator Sign-off', 'signOff'))}


def fert_ehd_for(block, harvest_day, fert_rows):
    """Latest application date + exclusion period for this block, up to the harvest date."""
    best = None
    key = blocks_of(block)
    for f in fert_rows:
        excl = num(g(f, 'Exclusion Period (days)', 'exclusionPeriod'))
        day = as_date(g(f, 'Date', 'date'))
        if excl is None or not day or (harvest_day and day > harvest_day):
            continue
        if not set(key) & set(blocks_of(g(f, 'Block', 'block'))):
            continue
        e = day + dt.timedelta(days=int(excl))
        best = e if best is None or e > best else best
    return best


def harvest_cols(r, ctx):
    ehd = as_date(g(r, 'Earliest Harvest Date (EHD)', 'ehd'))
    hday = as_date(g(r, 'Date', 'date'))
    fehd = fert_ehd_for(g(r, 'Block', 'block'), hday, ctx['rows'].get('fertigation', []))
    bins = txt(g(r, 'Quantity', 'quantity'))
    kg = txt(g(r, 'Weight (kg)', 'weightKg'))
    released = txt(g(r, 'Inspected and Approved for Release', 'releaseApproved'))
    return {'B': join(g(r, 'Crop', 'crop'), g(r, 'Variety', 'variety'), sep=' / '), 'C': txt(g(r, 'Block', 'block')),
            'D': ehd.strftime('%d/%m/%Y') if ehd else '', 'E': fehd.strftime('%d/%m/%Y') if fehd else '', 'F': '',
            'G': d(g(r, 'Date', 'date')), 'H': d(g(r, 'Packing Date', 'packingDate')),
            'I': txt(g(r, 'Lot ID', 'lotId')),
            'J': join(g(r, 'Customer', 'customer'), g(r, 'Destination', 'destination'), sep=' / '),
            'K': txt(g(r, 'Delivery Docket', 'docket')),
            'L': join((bins + ' bins') if bins else '', (kg + ' kg') if kg else '', sep=', '),
            'M': released, 'N': txt(g(r, 'Released By', 'releasedBy')) if released else '',
            'O': d(g(r, 'Release Date', 'releaseDate')) if released else ''}


def packing_cols(r, ctx):
    return {'B': d(g(r, 'Packing Date', 'date')), 'C': txt(g(r, 'Pack Type', 'packType')),
            'D': txt(g(r, 'Packaging Material', 'packagingMaterial')), 'E': txt(g(r, 'Supplier Business Name', 'supplier')),
            'F': d(g(r, 'Receival Date', 'receivalDate')), 'G': txt(g(r, 'Batch ID Code', 'batchId')),
            'H': txt(g(r, 'Quantity / Units', 'quantity')), 'I': txt(g(r, 'Customer and/or Destination', 'destination')),
            'J': d(g(r, 'Dispatch Date', 'dispatchDate')), 'K': txt(g(r, 'Completed By', 'completedBy'))}


def calibration_cols(r, ctx):
    unit = txt(g(r, 'Unit', 'unit'))
    target = txt(g(r, 'Target Output', 'targetOutput'))
    meas = txt(g(r, 'Measured Output', 'measuredOutput'))
    var = txt(g(r, 'Variance (%)', 'variancePct'))
    reading = join(('Measured ' + join(meas, unit)) if meas else '', ('(' + var + '%)') if var else '',
                   ('– ' + txt(g(r, 'Result', 'result'))) if g(r, 'Result', 'result') else '')
    nxt = d(g(r, 'Next Due', 'nextDue'))
    return {'A': d(g(r, 'Date', 'date')),
            'B': join(g(r, 'Equipment', 'equipment'), ('ID ' + txt(g(r, 'Equipment ID', 'equipmentId'))) if g(r, 'Equipment ID', 'equipmentId') else '', sep=' – '),
            'C': txt(g(r, 'Equipment Location', 'equipmentLocation')), 'D': txt(g(r, 'Method', 'method')),
            'E': ('Target ' + join(target, unit)) if target else '', 'F': reading,
            'G': join(g(r, 'Action Taken', 'actionTaken'), ('Next due ' + nxt) if nxt else '', g(r, 'Notes', 'notes'), sep='; '),
            'H': txt(g(r, 'Calibrated By', 'calibratedBy', 'Completed By', 'completedBy'))}


def training_cols(r, ctx):
    comp = txt(g(r, 'Competency Checked', 'competencyChecked'))
    return {'B': txt(g(r, 'Trainee', 'trainee')), 'C': txt(g(r, 'Trainer / Provider', 'trainer')),
            'D': join(g(r, 'Topic', 'topic'), ('(cert. ' + txt(g(r, 'Certificate No.', 'certificateNo')) + ')') if g(r, 'Certificate No.', 'certificateNo') else ''),
            'E': d(g(r, 'Date', 'date')), 'F': d(g(r, 'Expiry', 'expiry')),
            'G': txt(g(r, 'Trainee Sign-off', 'signOff')), 'H': 'Yes' if comp == 'Yes' else ''}


def bait_cols(r, ctx):
    return {'A': d(g(r, 'Date', 'date')), 'B': txt(g(r, 'Area / Bait Station', 'areaStation')), 'C': txt(g(r, 'Result', 'result')),
            'D': txt(g(r, 'Action Taken', 'actionTaken')), 'E': txt(g(r, 'Checked By', 'checkedBy'))}


def pest_cols(r, ctx):
    return {'A': d(g(r, 'Date', 'date')), 'B': txt(g(r, 'Location of Sighting', 'location')),
            'C': txt(g(r, 'Pest Sighted / Activity', 'pest')), 'D': txt(g(r, 'Name of Person Reporting', 'reportedBy')),
            'E': txt(g(r, 'Action Taken', 'actionTaken')), 'F': txt(g(r, 'Completed By', 'completedBy'))}


def is_slashing(r):
    return txt(g(r, 'Activity', 'activity')).lower().startswith('slashing')


def slashing_cols(r, ctx):
    blocks = txt(g(r, 'Blocks', 'blocks')) or txt(g(r, 'Equipment / Area', 'equipmentArea'))
    return {'A': d(g(r, 'Date', 'date')), 'B': join(blocks, ('(' + txt(g(r, 'Crop', 'crop')) + ')') if g(r, 'Crop', 'crop') else ''),
            'C': txt(g(r, 'Done By', 'doneBy')), 'D': '',
            'E': join(g(r, 'Details', 'details'), g(r, 'Notes', 'notes'), sep='; ')}


def visitor_cols(r, ctx):
    return {'A': d(g(r, 'Date', 'date')), 'B': txt(g(r, 'Visitor', 'visitorName')), 'C': txt(g(r, 'Company', 'company')),
            'D': txt(g(r, 'Purpose', 'purpose')), 'E': t(g(r, 'Time In', 'timeIn')), 'F': t(g(r, 'Time Out', 'timeOut')),
            'G': txt(g(r, 'Health Declaration', 'healthDeclaration')), 'H': txt(g(r, 'Hygiene Briefing', 'hygieneBriefed')),
            'I': txt(g(r, 'Host', 'host')), 'J': txt(g(r, 'Notes', 'notes'))}


TABLE_FORMS = [
    dict(code='S11', title='Crop Protection Products Application Record', template='Form_S11 Crop Protection Products Application Record_V*.xlsx',
         type='spray', first=9, last=20, cols=spray_cols),
    dict(code='S11', title='Crop Protection Products Inventory Record', template='Form_S11 Crop Protection Products Inventory Record_V*.xlsx',
         type='chemical', where=chem_inventory_rows, first=9, last=17, cols=chem_inventory_cols),
    dict(code='S11', title='Chemical Authorisation Record', template='Form_S11 Chemical Authorisation Record_V*.xlsx',
         type='chemauth', first=13, last=20, cols=chemauth_cols, latest_by=('Authorised Person', 'authorisedPerson'),
         extra=lambda rows: {'B8': txt(next((g(r, 'Person Responsible For Chemicals', 'responsiblePerson') for r in reversed(rows)
                                              if g(r, 'Person Responsible For Chemicals', 'responsiblePerson')), ''))}),
    dict(code='S12', title='Fertilisers and Soil Additives Application Record', template='Form_S12 Fertilisers and Soil Additives Application Record_V*.xlsx',
         type='fertigation', first=7, last=20, cols=fert_cols),
    dict(code='P26', title='Harvest, Packing and Dispatch Record', template='Form_P26 Harvest, Packing and Dispatch Record_V*.xlsx',
         type='harvest', first=10, last=21, cols=harvest_cols),
    dict(code='P27', title='Packing Record', template='Form_P27 Packing Record_V*.xlsx',
         type='packing', first=8, last=21, cols=packing_cols),
    dict(code='S15', title='Calibration Record', template='Form_S15 Calibration Record_V*.xlsx',
         type='calibration', first=8, last=19, cols=calibration_cols),
    dict(code='M3', title='Training Record', template='Form_M3 Training Record_V*.xlsx',
         type='training', first=10, last=23, cols=training_cols),
    dict(code='S19', title='Pest Bait Station Monitoring Record', template='Form_S19 Pest Bait Station Monitoring Record_V*.xlsx',
         type='bait', first=8, last=19, cols=bait_cols),
    dict(code='S19', title='Pest Sighting Record', template='Form_S19 Pest Sighting Record_V*.xlsx',
         type='pestsighting', first=8, last=19, cols=pest_cols),
    # Kinagin record forms (made in the Excel conversion; not Freshcare templates)
    dict(code='Kinagin', title='Slashing Record', template='Kinagin - Slashing Record.xlsx',
         type='maintenance', where=is_slashing, first=8, last=67, cols=slashing_cols),
    dict(code='Kinagin', title='Visitor Sign-in Register', template='Kinagin - Visitor Sign-in Register.xlsx',
         type='visitor', first=8, last=107, cols=visitor_cols),
]

# ---------- record forms ----------
CAR_FORM = dict(code='M4', title='Corrective Action Record (CAR)', template='Form_M4 Corrective Action Record (CAR)_V*.xlsx', type='car')


def car_cells(r):
    return {'C6': d(g(r, 'Date Raised', 'Date', 'date')), 'E6': txt(g(r, 'Completed By', 'completedBy')),
            'B9': txt(g(r, 'Problem', 'problem')), 'B12': txt(g(r, 'Root Cause', 'rootCause')),
            'D14': txt(g(r, 'Occurred Before', 'occurredBefore')), 'B18': txt(g(r, 'Short-term Fix', 'shortFix')),
            'C20': txt(g(r, 'Responsible', 'responsible')), 'E20': d(g(r, 'Short-term Fix Completed', 'shortFixDone')),
            'B24': txt(g(r, 'Long-term Fix', 'longFix')),
            'C26': txt(g(r, 'Long-term Fix Responsible', 'longFixResponsible')) if g(r, 'Long-term Fix', 'longFix') else '',
            'E26': d(g(r, 'Long-term Fix Completed', 'longFixDone')),
            'D29': txt(g(r, 'Effective', 'effective')) if txt(g(r, 'Effective', 'effective')) in ('Yes', 'No') else '',
            'C33': txt(g(r, 'Verified By', 'verifiedBy')), 'C34': d(g(r, 'Date Verified', 'verifiedDate'))}
    # signatures (C21, C27, E33) are left blank on purpose: the CAR form on the phone has no sign-off.


COMPLAINT_FORM = dict(code='M4', title='Complaint Record', template='Form_M4 Complaint Register_V*.xlsx',
                      type='complaint', sheet='2. Complaint Record', key=('Complaint Number', 'complaintNo'))
COMPLAINT_CELLS = [
    ('C7', 'Complaint Number', 'complaintNo', txt), ('E7', 'Date and Time Received', 'receivedAt', txt),
    ('G7', 'Received By', 'receivedBy', txt), ('I7', 'How Received', 'howReceived', txt),
    ('C8', 'Customer / Complainant', 'customer', txt), ('E8', 'Contact Details', 'contact', txt),
    ('G8', 'Produce / Variety', 'produce', txt), ('I8', 'Batch, Lot or Date Code', 'lotCode', txt),
    ('C9', 'Date Supplied', 'dateSupplied', d), ('E9', 'Quantity Affected', 'quantityAffected', txt),
    ('G9', 'Complaint Type', 'complaintType', txt), ('I9', 'Immediate Risk?', 'immediateRisk', txt),
    ('C11', 'Details of Feedback or Complaint', 'details', txt),
    ('C20', 'Person Investigating', 'investigator', txt), ('E20', 'Investigation Started', 'investigationStarted', d),
    ('G20', 'Customer Requirements Checked?', 'requirementsChecked', txt), ('I20', 'Food-safety Risk Identified?', 'riskIdentified', txt),
    ('C22', 'What Was Checked', 'whatChecked', txt), ('C24', 'What Was Found', 'findings', txt),
    ('C26', 'Other Produce or Customer Affected?', 'otherAffected', txt), ('C28', 'Happened Before?', 'happenedBefore', txt),
    ('C33', 'Action Required?', 'actionRequired', txt), ('E33', 'CAR Required?', 'carRequired', txt),
    ('G33', 'CAR Number', 'carNumber', txt), ('I33', 'Person Responsible', 'actionResponsible', txt),
    ('C35', 'Immediate Action Taken', 'immediateAction', txt), ('C38', 'Further Action to Prevent Recurrence', 'furtherAction', txt),
    ('C41', 'Action Due Date', 'actionDue', d), ('E41', 'Action Completed Date', 'actionCompleted', d),
    ('G41', 'Effectiveness Checked By', 'effectivenessBy', txt), ('I41', 'Date Checked', 'effectivenessDate', d),
    ('C48', 'Response Provided By', 'responseBy', txt), ('E48', 'Response Date', 'responseDate', d),
    ('G48', 'How Customer Was Advised', 'responseHow', txt), ('I48', 'Customer Accepted Response?', 'responseAccepted', txt),
    ('C50', 'Response Provided to Customer', 'responseText', txt),
    ('C54', 'Complaint Status', 'status', txt), ('E54', 'Closed By', 'closedBy', txt), ('G54', 'Date Closed', 'dateClosed', d),
    ('I54', 'Evidence / Record Location', 'evidenceLocation', txt),
    ('C61', 'Included in Complaint Review?', 'inReview', txt), ('E61', 'Review Date', 'reviewDate', d),
    ('G61', 'Recurring Issue Identified?', 'recurring', txt), ('I61', 'Further Action / CAR Reference', 'reviewAction', txt),
]

PROCESS_FORM = dict(code='P26', title='Process Monitoring Record', template='Form_P26 Process Monitoring Record_V*.xlsx',
                    type='process', first=15, last=30)
PROCESS_HEADER = [('B7', 'Date', 'date', d), ('E7', 'Equipment', 'equipment', txt), ('I7', 'Line', 'line', txt),
                  ('B10', 'Chemical Name', 'chemicalName', txt), ('E10', 'Tank Size', 'tankSize', txt),
                  ('I10', 'Tank Mixing Rate', 'mixingRate', txt), ('B11', 'Chemical Batch / DOM', 'chemicalBatch', txt),
                  ('E11', 'WHP', 'whp', txt), ('I11', 'Application Method', 'applicationMethod', txt)]


def process_line(r):
    return {'A': t(g(r, 'Start Time', 'startTime')), 'B': t(g(r, 'Finish Time', 'finishTime')),
            'C': txt(g(r, 'Product Treated', 'productTreated')), 'D': txt(g(r, 'Rate of Application', 'rate')),
            'E': txt(g(r, 'Quantity Applied', 'quantityApplied')), 'F': txt(g(r, 'Contact Time (secs)', 'contactTime')),
            'G': txt(g(r, 'Monitoring Results', 'monitoringResults')), 'H': txt(g(r, 'Process Adjustments', 'adjustments')),
            'I': txt(g(r, 'Name of Worker', 'worker'))}


COMPOST_FORM = dict(code='S12', title='Fertilisers and Soil Additives Treatment Record',
                    template='Form_S12 Fertilisers and Soil Additives Treatment Record_V*.xlsx',
                    type='compost', sheet='Treatment Record', first=15, last=32, key=('Batch ID', 'batchId'))
COMPOST_HEADER = [('H5', 'Treatment Site / Pile ID', 'site', txt), ('D6', 'Batch ID', 'batchId', txt),
                  ('H6', 'Estimated Batch Quantity', 'batchQuantity', txt), ('D7', 'Treatment Start Date', 'startDate', d),
                  ('H7', 'Treatment End Date', 'endDate', d), ('D8', 'Composition and Feedstock Sources', 'composition', txt),
                  ('D9', 'Treatment Method and Process Reference', 'method', txt),
                  ('D10', 'Process Limits and Monitoring Schedule', 'limits', txt),
                  ('D11', 'Person Responsible for Treatment', 'responsible', txt)]
COMPOST_VERIFY = [('D36', 'Process Limits Met? Evidence Checked', 'limitsMet', txt),
                  ('D37', 'Deviations, Corrective Actions and Outcome', 'deviations', txt),
                  ('D38', 'Lab, Sampling Date and Report Reference', 'labReference', txt),
                  ('D39', 'E. coli (cfu/g)', 'ecoli', txt), ('H39', 'Salmonella (per 25 g)', 'salmonella', txt),
                  ('D40', 'Batch Decision and Conditions', 'decision', txt), ('D41', 'Reviewed By', 'reviewedBy', txt),
                  ('H41', 'Review Date', 'reviewDate', d)]


def compost_line(r):
    return {'B': d(g(r, 'Date', 'date')), 'C': t(g(r, 'Time', 'time')), 'D': txt(g(r, 'Cycle / Stage', 'stage')),
            'E': txt(g(r, 'Monitoring Point', 'point')), 'F': txt(g(r, 'Temperature (°C)', 'temperature')),
            'G': txt(g(r, 'Turn / Process Action', 'action')),
            'H': txt(g(r, 'Other Readings, Deviations and Actions', 'otherReadings')), 'I': txt(g(r, 'Operator', 'operator'))}


def is_reading(r):
    return txt(g(r, 'Entry Type', 'entryType')) in ('', 'Monitoring reading')
