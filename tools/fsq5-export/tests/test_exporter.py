"""Unit tests for the FSQ5 exporter. They build a small stand-in template, so the
Freshcare templates (not kept in this repository) are not needed.

    python3 -m unittest discover -s tools/fsq5-export/tests
"""
import datetime as dt
import os
import sys
import tempfile
import unittest
import zipfile

import openpyxl

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import forms as F  # noqa: E402
import fsq5_export as X  # noqa: E402
from xlsxfill import Workbook  # noqa: E402


def make_template(path, title='Bait Station Record'):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = title
    ws['A1'] = 'S19: Pest Bait Station Monitoring Record'
    ws['A4'] = 'Business name:'
    ws.merge_cells('B4:E4')
    for i, h in enumerate(['Date', 'Area/bait station', 'Result', 'Action taken', 'Checked by']):
        ws.cell(7, i + 1, h)
    ws['A20'] = 'footer note'
    ws.print_area = 'A1:E20'
    ws.page_setup.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    wb.save(path)


class XlsxFillTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.tpl = os.path.join(self.dir, 'Form_S19 Pest Bait Station Monitoring Record_V2.xlsx')
        make_template(self.tpl)

    def test_clone_and_fill(self):
        wb = Workbook(self.tpl)
        name = wb.clone_sheet('Bait Station Record', 'Bait Station Record (2)')
        wb.fill('Bait Station Record', {'A8': 'one'})
        wb.fill(name, {'A8': 'two', 'E8': 3})
        wb.set_active_first()
        out = os.path.join(self.dir, 'out.xlsx')
        wb.save(out)
        book = openpyxl.load_workbook(out)
        self.assertEqual(book.sheetnames, ['Bait Station Record', 'Bait Station Record (2)'])
        self.assertEqual(book.worksheets[1]['A7'].value, 'Date')          # headings copied
        self.assertEqual(book.worksheets[1]['A20'].value, 'footer note')
        self.assertEqual(book.worksheets[0]['A8'].value, 'one')
        self.assertEqual(book.worksheets[1]['A8'].value, 'two')
        self.assertEqual(book.worksheets[1]['E8'].value, 3)
        self.assertIn('B4:E4', [str(m) for m in book.worksheets[1].merged_cells.ranges])
        self.assertEqual(book.worksheets[1].print_area, "'Bait Station Record (2)'!$A$1:$E$20")
        ct = zipfile.ZipFile(out).read('[Content_Types].xml').decode()
        self.assertEqual(ct.count('worksheet+xml'), 2)   # new sheet part registered

    def test_refuses_merged_non_top_left(self):
        wb = Workbook(self.tpl)
        with self.assertRaises(ValueError):
            wb.fill('Bait Station Record', {'C4': 'x'})

    def test_export_table_with_overflow(self):
        rows = [{'Date': dt.date(2026, 12, 1) + dt.timedelta(days=i), 'Area / Bait Station': 'Station %d' % (i + 1),
                 'Result': 'No activity', 'Checked By': 'Worker'} for i in range(15)]
        form = dict(F.TABLE_FORMS[[f['type'] for f in F.TABLE_FORMS].index('bait')])
        path, n, npages = X.write_table(form, self.tpl, rows, {'rows': {}}, self.dir, 'Test Farm', 'p')
        self.assertEqual((n, npages), (15, 2))
        book = openpyxl.load_workbook(path)
        first, second = book.worksheets
        self.assertEqual(first['B4'].value, 'Test Farm')
        self.assertEqual(first['A8'].value, '01/12/2026')
        self.assertEqual(first['B19'].value, 'Station 12')
        self.assertEqual(second['B8'].value, 'Station 13')
        self.assertEqual(second['B4'].value, 'Test Farm')   # business name copied with the page
        self.assertIsNone(second['B11'].value)


class MappingTests(unittest.TestCase):
    def test_spray_ehd_from_whp(self):
        r = {'Date': dt.datetime(2026, 12, 1), 'Withholding Periods': '14; 21'}
        self.assertEqual(F.spray_ehd(r), dt.date(2026, 12, 22))
        self.assertEqual(F.spray_ehd({'Date': '2026-12-01', 'Earliest Harvest Date': '2026-12-05'}), dt.date(2026, 12, 5))
        self.assertIsNone(F.spray_ehd({'Date': '2026-12-01'}))

    def test_spray_columns_keep_blanks_blank(self):
        cols = F.spray_cols({'Date': '2026-12-01', 'Block': 'Mac 3', 'Products': 'A', 'Applicator': 'W'}, {})
        self.assertEqual(cols['M'], '')          # no sign-off recorded -> no signature
        self.assertEqual(cols['C'], '')
        self.assertEqual(cols['L'], 'W')

    def test_fertiliser_ehd(self):
        fert = [{'Date': '2026-11-20', 'Block': 'Mac 3', 'Exclusion Period (days)': '90'},
                {'Date': '2026-11-25', 'Block': 'Mac 4', 'Exclusion Period (days)': '180'}]
        self.assertEqual(F.fert_ehd_for('Mac 3', dt.date(2026, 12, 2), fert), dt.date(2027, 2, 18))
        self.assertIsNone(F.fert_ehd_for('Mac 9', dt.date(2026, 12, 2), fert))

    def test_inventory_only_received_and_disposed(self):
        self.assertTrue(F.chem_inventory_rows({'Movement': 'Received (purchase)'}))
        self.assertTrue(F.chem_inventory_rows({'Movement': 'Disposed / returned'}))
        self.assertFalse(F.chem_inventory_rows({'Movement': 'Stocktake count'}))

    def test_never_reads_users(self):
        self.assertIn('Users', F.NEVER_READ)
        self.assertNotIn('Users', F.TAB_TYPES)

    def test_complaint_entries_join(self):
        rows = [{'Complaint Number': 'C-1', 'Details of Feedback or Complaint': 'x', 'Complaint Status': 'Open'},
                {'Complaint Number': 'C-1', 'Complaint Status': 'Closed'}]
        (k, entries), = X.merge_entries(rows, ('Complaint Number', 'complaintNo'))
        self.assertEqual(X.latest_value(entries, 'Complaint Status', 'status'), 'Closed')
        self.assertEqual(X.latest_value(entries, 'Details of Feedback or Complaint', 'details'), 'x')


if __name__ == '__main__':
    unittest.main()
