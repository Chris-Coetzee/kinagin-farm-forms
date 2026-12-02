#!/usr/bin/env python3
"""Fill the official Freshcare FSQ5 record templates from the Kinagin Farm Forms Google Sheet.

Run on a computer (not on the phones):

  python3 fsq5_export.py --templates "FSQ5 forms folder" --sheet-xlsx "Kinagin Farm Records.xlsx" --out exports
  KINAGIN_TOKEN=... python3 fsq5_export.py --templates "FSQ5 forms folder" --url https://script.google.com/.../exec --out exports

Source: either a downloaded copy of the Google Sheet (File > Download > Microsoft Excel)
or the Apps Script web app (read-only GET requests, needs the farm sync key in the
KINAGIN_TOKEN environment variable). The exporter never writes to the Sheet and never
reads the Users or Employees tabs.

Output: one .xlsx per FSQ5 form (one per CAR, complaint, compost batch and packing
session), made from the official template so the Freshcare logo, formatting, drop-down
lists and print setup are kept. When a form's table is full, an overflow page
("<sheet> (2)", "(3)" ...) is added as an exact copy of the form page.
"""
import argparse
import datetime as dt
import glob
import json
import os
import re
import sys
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import forms as F  # noqa: E402
from xlsxfill import Workbook, col2n, split_ref, safe_sheet_name  # noqa: E402

DEFAULT_BUSINESS = 'Seth Investment Pty Ltd – Kinagin Farm'


# ---------------- loading ----------------
def load_sheet_xlsx(path):
    """{type: [row dict]} from a downloaded copy of the Google Sheet."""
    import openpyxl
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    out = {}
    for ws in wb.worksheets:
        if ws.title in F.NEVER_READ:
            continue
        if ws.title == 'Other':
            it = ws.iter_rows(values_only=True)
            head = [str(h or '') for h in next(it, [])]
            for row in it:
                rec = dict(zip(head, row))
                try:
                    data = json.loads(rec.get('Data') or '')
                except (TypeError, ValueError):
                    continue
                typ = str(data.get('type') or rec.get('Type') or '').lower()
                if typ:
                    out.setdefault(typ, []).append(data)
            continue
        typ = F.TAB_TYPES.get(ws.title)
        if not typ:
            continue
        it = ws.iter_rows(values_only=True)
        head = [str(h or '') for h in next(it, [])]
        for row in it:
            rec = {h: v for h, v in zip(head, row) if h}
            out.setdefault(typ, []).append(rec)
    return out


def load_web_app(url, key):
    out = {}
    for typ in sorted(set(F.TAB_TYPES.values())):
        q = urllib.parse.urlencode({'type': typ, 'token': key})
        with urllib.request.urlopen(url + ('&' if '?' in url else '?') + q, timeout=60) as res:
            data = json.loads(res.read().decode('utf8'))
        if data.get('status') != 'ok':
            raise SystemExit('The Sheet refused the request for %s: %s' % (typ, data.get('message')))
        out[typ] = data.get('rows') or []
    return out


def useful(r):
    skip = {'Timestamp', 'timestamp', 'Business', 'business', 'Form Version', 'formVersion', 'type', 'Record ID', 'recordId', 'id'}
    return any(not F.blank(v) for k, v in r.items() if k not in skip)


def prepare(rows_by_type, start, end, exclude_ids):
    out = {}
    for typ, rows in rows_by_type.items():
        keep = []
        for r in rows:
            if not useful(r):
                continue
            rid = F.txt(F.g(r, 'Record ID', 'recordId'))
            if rid and rid in exclude_ids:
                continue
            day = F.row_date(r)
            if start and (not day or day < start):
                continue
            if end and (not day or day > end):
                continue
            keep.append(r)
        keep.sort(key=lambda r: (F.row_date(r) or dt.date.min, F.txt(F.g(r, 'Start Time', 'startTime', 'Time', 'time', 'Timestamp', 'timestamp'))))
        out[typ] = keep
    return out


# ---------------- template helpers ----------------
def find_template(folder, pattern):
    hits = glob.glob(os.path.join(folder, pattern))
    if not hits:
        return None

    def ver(p):
        m = re.search(r'_V(\d+)', os.path.basename(p))
        return int(m.group(1)) if m else 0
    return sorted(hits, key=ver)[-1]


def business_cell(wb, sheet):
    """Top-left cell of the box next to 'Business name:' on this sheet (or None)."""
    merged = wb.merged(sheet)
    for r in range(1, 8):
        for c in range(1, 4):
            ref = '%s%d' % (chr(64 + c), r)
            if 'business name' in wb.value(sheet, ref).lower():
                end = c
                for (c1, r1, c2, r2) in merged:
                    if c1 == c and r1 == r:
                        end = c2
                return '%s%d' % (chr(64 + end + 1), r)
    return None


def put_business(wb, sheet, business):
    ref = business_cell(wb, sheet)
    if ref and not wb.value(sheet, ref).strip():
        wb.fill(sheet, {ref: business})


def pages(items, size):
    return [items[i:i + size] for i in range(0, len(items), size)] or [[]]


def overflow_name(base, n):
    suffix = ' (%d)' % n
    return safe_sheet_name(base[:31 - len(suffix)] + suffix)


def slug(text):
    return re.sub(r'[^A-Za-z0-9 ,()&.-]+', '-', text).strip()


# ---------------- writers ----------------
def write_table(form, tpl, rows, ctx, out_dir, business, period):
    wb = Workbook(tpl)
    sheet = form.get('sheet') or wb.sheet_names()[0]
    size = form['last'] - form['first'] + 1
    all_rows = rows
    if form.get('latest_by'):
        latest = {}
        for r in rows:
            latest[F.txt(F.g(r, *form['latest_by'])).lower()] = r
        rows = sorted(latest.values(), key=lambda r: F.txt(F.g(r, *form['latest_by'])).lower())
    filled = [form['cols'](r, ctx) for r in rows]
    chunks = pages(filled, size)
    put_business(wb, sheet, business)
    if form.get('extra'):
        wb.fill(sheet, form['extra'](all_rows))
    names = [sheet]
    for n in range(2, len(chunks) + 1):
        names.append(wb.clone_sheet(sheet, overflow_name(sheet, n), after=names[-1]))
    for name, chunk in zip(names, chunks):
        cells = {}
        for i, cols in enumerate(chunk):
            for col, val in cols.items():
                cells['%s%d' % (col, form['first'] + i)] = val
        wb.fill(name, cells)
        wb.fit_one_page(name)
    wb.set_active_first()
    fname = '%s %s - Kinagin - %s.xlsx' % (form['code'], form['title'], period)
    path = os.path.join(out_dir, slug(fname))
    wb.save(path)
    return path, len(rows), len(chunks)


def merge_entries(rows, key):
    """Join entries with the same key (later non-blank values win)."""
    groups = {}
    order = []
    for r in rows:
        k = F.txt(F.g(r, *key))
        if not k:
            continue
        if k not in groups:
            groups[k] = []
            order.append(k)
        groups[k].append(r)
    return [(k, groups[k]) for k in order]


def latest_value(entries, header, field):
    v = ''
    for r in entries:
        x = F.g(r, header, field)
        if not F.blank(x):
            v = x
    return v


def write_car(tpl, r, out_dir, business):
    wb = Workbook(tpl)
    sheet = wb.sheet_names()[0]
    put_business(wb, sheet, business)
    wb.fill(sheet, F.car_cells(r))
    wb.set_active_first()
    rid = F.txt(F.g(r, 'Record ID', 'recordId')) or F.d(F.g(r, 'Date Raised', 'date'))
    path = os.path.join(out_dir, slug('M4 Corrective Action Record - %s.xlsx' % rid))
    wb.save(path)
    return path


def write_complaint(tpl, number, entries, out_dir, business):
    wb = Workbook(tpl)
    sheet = F.COMPLAINT_FORM['sheet']
    for s in wb.sheet_names():
        put_business(wb, s, business)
    cells = {ref: fn(latest_value(entries, h, k)) for ref, h, k, fn in F.COMPLAINT_CELLS}
    wb.fill(sheet, cells)
    wb.set_active_first()
    path = os.path.join(out_dir, slug('M4 Complaint Record - %s.xlsx' % number))
    wb.save(path)
    return path


def write_paged_record(form, tpl, header_cells, line_fn, lines, out_dir, business, label, tail_cells=None):
    wb = Workbook(tpl)
    sheet = form.get('sheet') or wb.sheet_names()[0]
    put_business(wb, sheet, business)
    size = form['last'] - form['first'] + 1
    chunks = pages([line_fn(r) for r in lines], size)
    names = [sheet]
    for n in range(2, len(chunks) + 1):
        names.append(wb.clone_sheet(sheet, overflow_name(sheet, n), after=names[-1]))
    for i, (name, chunk) in enumerate(zip(names, chunks)):
        cells = dict(header_cells)
        if i == len(chunks) - 1 and tail_cells:
            cells.update(tail_cells)
        for j, cols in enumerate(chunk):
            for col, val in cols.items():
                cells['%s%d' % (col, form['first'] + j)] = val
        if i > 0:
            ref = business_cell(wb, name)
            if ref:
                cells.setdefault(ref, business)
        wb.fill(name, cells)
    wb.set_active_first()
    path = os.path.join(out_dir, slug('%s %s - %s.xlsx' % (form['code'], form['title'], label)))
    wb.save(path)
    return path, len(chunks)


# ---------------- main ----------------
def run(args):
    if args.sheet_xlsx:
        raw = load_sheet_xlsx(args.sheet_xlsx)
        source = os.path.basename(args.sheet_xlsx)
    else:
        key = os.environ.get('KINAGIN_TOKEN', '')
        if not key:
            raise SystemExit('Set the KINAGIN_TOKEN environment variable to the farm sync key.')
        raw = load_web_app(args.url, key)
        source = args.url
    start = F.as_date(args.date_from) if args.date_from else None
    end = F.as_date(args.date_to) if args.date_to else None
    rows = prepare(raw, start, end, set(args.exclude_record_id or []))
    dates = sorted(x for x in (F.row_date(r) for rs in rows.values() for r in rs) if x)
    period = '%s to %s' % ((start or (dates[0] if dates else dt.date.today())).isoformat(),
                           (end or (dates[-1] if dates else dt.date.today())).isoformat())
    os.makedirs(args.out, exist_ok=True)
    ctx = {'rows': rows}
    report = []
    missing = []

    for form in F.TABLE_FORMS:
        subset = [r for r in rows.get(form['type'], []) if form.get('where', lambda r: True)(r)]
        if not subset and not args.include_empty:
            continue
        tpl = find_template(args.templates, form['template'])
        if not tpl:
            missing.append(form['template'])
            continue
        path, n, npages = write_table(form, tpl, subset, ctx, args.out, args.business, period)
        report.append((path, '%d record(s), %d page(s)' % (n, npages)))

    tpl = find_template(args.templates, F.CAR_FORM['template'])
    for r in rows.get('car', []):
        if tpl:
            report.append((write_car(tpl, r, args.out, args.business), '1 CAR'))
        else:
            missing.append(F.CAR_FORM['template'])
            break

    tpl = find_template(args.templates, F.COMPLAINT_FORM['template'])
    for number, entries in merge_entries(rows.get('complaint', []), F.COMPLAINT_FORM['key']):
        if not tpl:
            missing.append(F.COMPLAINT_FORM['template'])
            break
        report.append((write_complaint(tpl, number, entries, args.out, args.business), '%d entr(ies) joined' % len(entries)))

    tpl = find_template(args.templates, F.PROCESS_FORM['template'])
    sessions = {}
    for r in rows.get('process', []):
        k = (F.d(F.g(r, 'Date', 'date')), F.txt(F.g(r, 'Equipment', 'equipment')), F.txt(F.g(r, 'Line', 'line')))
        sessions.setdefault(k, []).append(r)
    for k, entries in sessions.items():
        if not tpl:
            missing.append(F.PROCESS_FORM['template'])
            break
        header = {ref: fn(latest_value(entries, h, f)) for ref, h, f, fn in F.PROCESS_HEADER}
        path, n = write_paged_record(F.PROCESS_FORM, tpl, header, F.process_line, entries, args.out, args.business,
                                     ' '.join(x for x in (as_iso(k[0]), k[1], k[2]) if x))
        report.append((path, '%d check(s), %d page(s)' % (len(entries), n)))

    tpl = find_template(args.templates, F.COMPOST_FORM['template'])
    for batch, entries in merge_entries(rows.get('compost', []), F.COMPOST_FORM['key']):
        if not tpl:
            missing.append(F.COMPOST_FORM['template'])
            break
        header = {ref: fn(latest_value(entries, h, f)) for ref, h, f, fn in F.COMPOST_HEADER}
        tail = {ref: fn(latest_value(entries, h, f)) for ref, h, f, fn in F.COMPOST_VERIFY}
        readings = [r for r in entries if F.is_reading(r)]
        path, n = write_paged_record(F.COMPOST_FORM, tpl, header, F.compost_line, readings, args.out, args.business,
                                     'batch ' + batch, tail)
        report.append((path, '%d reading(s), %d page(s)' % (len(readings), n)))

    print('Source: %s' % source)
    print('Period: %s' % period)
    for path, what in report:
        print('  wrote %s  (%s)' % (os.path.basename(path), what))
    for m in sorted(set(missing)):
        print('  SKIPPED (template not found in --templates): %s' % m)
    if not report:
        print('  nothing to export for this period')
    return report


def as_iso(ddmmyyyy):
    x = F.as_date(ddmmyyyy)
    return x.isoformat() if x else ddmmyyyy


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    src = p.add_mutually_exclusive_group(required=True)
    src.add_argument('--sheet-xlsx', help='downloaded copy of the Google Sheet (.xlsx)')
    src.add_argument('--url', help='Apps Script web app URL (key read from KINAGIN_TOKEN)')
    p.add_argument('--templates', required=True, help='folder with the official FSQ5 .xlsx templates')
    p.add_argument('--out', required=True, help='folder for the filled forms')
    p.add_argument('--from', dest='date_from', help='first date to include (YYYY-MM-DD)')
    p.add_argument('--to', dest='date_to', help='last date to include (YYYY-MM-DD)')
    p.add_argument('--business', default=DEFAULT_BUSINESS, help='text for the "Business name" box')
    p.add_argument('--exclude-record-id', action='append', help='leave out a record (e.g. a test entry); repeatable')
    p.add_argument('--include-empty', action='store_true', help='also write blank forms that have no records')
    return run(p.parse_args(argv))


if __name__ == '__main__':
    main()
