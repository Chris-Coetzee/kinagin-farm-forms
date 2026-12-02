"""XML-level .xlsx filler for the official Freshcare FSQ5 forms.

Why XML level: the FSQ5 templates keep the Freshcare logo as an in-cell picture
(Excel "richData"), plus data validations, merged cells and print settings.
Round-tripping them through openpyxl drops the logo, so this module edits the
worksheet XML directly and copies every other part of the package unchanged.

Features
  * fill(sheet, {"B9": "text", "C9": 12.5})  - writes values (inline strings),
    refuses formula cells, logo cells and cells inside a merged range that are
    not the top-left cell, and grows row heights so long text stays readable.
  * clone_sheet(name, new_name)              - adds an overflow page: an exact
    copy of the sheet (logo, formatting, validations, print setup) placed right
    after it, with its print area / titles copied too.
"""
import math
import posixpath
import re
import zipfile

from lxml import etree

NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
PNS = 'http://schemas.openxmlformats.org/package/2006/relationships'
CTNS = 'http://schemas.openxmlformats.org/package/2006/content-types'
VTNS = 'http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes'
XRNS = 'http://schemas.microsoft.com/office/spreadsheetml/2014/revision'
WS_TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet'
WS_CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml'
XML_SPACE = '{http://www.w3.org/XML/1998/namespace}space'


def q(tag, ns=NS):
    return '{%s}%s' % (ns, tag)


def col2n(col):
    n = 0
    for ch in col:
        n = n * 26 + ord(ch) - 64
    return n


def n2col(n):
    s = ''
    while n:
        n, r = divmod(n - 1, 26)
        s = chr(65 + r) + s
    return s


def split_ref(ref):
    m = re.match(r'([A-Z]+)(\d+)$', ref)
    if not m:
        raise ValueError('bad cell reference %r' % ref)
    return m.group(1), int(m.group(2))


def _xml(data):
    return etree.fromstring(data)


def _bytes(root):
    return etree.tostring(root, xml_declaration=True, encoding='UTF-8', standalone=True)


def safe_sheet_name(name):
    name = re.sub(r'[\[\]:*?/\\]', '-', name).strip("'")
    return name[:31]


class Workbook:
    """An .xlsx package held in memory."""

    def __init__(self, path):
        with zipfile.ZipFile(path) as z:
            self.order = [i.filename for i in z.infolist()]
            self.infos = {i.filename: i for i in z.infolist()}
            self.parts = {n: z.read(n) for n in self.order}

    # ---- package helpers ----
    def _sheets(self):
        wb = _xml(self.parts['xl/workbook.xml'])
        rels = _xml(self.parts['xl/_rels/workbook.xml.rels'])
        rmap = {r.get('Id'): r.get('Target') for r in rels}
        out = []
        for s in wb.iter(q('sheet')):
            t = rmap[s.get(q('id', RNS))]
            t = t.lstrip('/') if t.startswith('/') else posixpath.normpath(posixpath.join('xl', t))
            out.append((s.get('name'), t))
        return out

    def sheet_names(self):
        return [n for n, _ in self._sheets()]

    def part_of(self, sheet):
        for n, p in self._sheets():
            if n == sheet:
                return p
        raise KeyError('no sheet %r (have %s)' % (sheet, self.sheet_names()))

    def _put(self, name, data):
        if name not in self.parts:
            self.order.append(name)
        self.parts[name] = data

    def _new_name(self, pattern, start=1):
        k = start
        while pattern % k in self.parts:
            k += 1
        return pattern % k

    @staticmethod
    def _rels_name(part):
        d, f = posixpath.split(part)
        return posixpath.join(d, '_rels', f + '.rels')

    # ---- reading ----
    def merged(self, sheet):
        root = _xml(self.parts[self.part_of(sheet)])
        out = []
        mc = root.find(q('mergeCells'))
        if mc is not None:
            for m in mc:
                a, b = (m.get('ref').split(':') + [m.get('ref')])[:2]
                ca, ra = split_ref(a)
                cb, rb = split_ref(b)
                out.append((col2n(ca), ra, col2n(cb), rb))
        return out

    def value(self, sheet, ref):
        """Plain text of one cell (shared strings, inline strings or numbers)."""
        root = _xml(self.parts[self.part_of(sheet)])
        for c in root.iter(q('c')):
            if c.get('r') == ref:
                if c.get('t') == 'inlineStr':
                    return ''.join(t.text or '' for t in c.iter(q('t')))
                v = c.find(q('v'))
                if v is None:
                    return ''
                if c.get('t') == 's':
                    sst = _xml(self.parts['xl/sharedStrings.xml'])
                    si = sst.findall(q('si'))[int(v.text)]
                    return ''.join(t.text or '' for t in si.iter(q('t')))
                return v.text or ''
        return ''

    # ---- writing ----
    def fill(self, sheet, cells):
        part = self.part_of(sheet)
        root = _xml(self.parts[part])
        sd = root.find(q('sheetData'))
        merged = []
        mc = root.find(q('mergeCells'))
        if mc is not None:
            for m in mc:
                a, b = (m.get('ref').split(':') + [m.get('ref')])[:2]
                ca, ra = split_ref(a)
                cb, rb = split_ref(b)
                merged.append((col2n(ca), ra, col2n(cb), rb))
        rows = {int(r.get('r')): r for r in sd.findall(q('row'))}
        widths = {}
        dflt = 8.43
        sfp = root.find(q('sheetFormatPr'))
        if sfp is not None and sfp.get('defaultColWidth'):
            dflt = float(sfp.get('defaultColWidth'))
        cols = root.find(q('cols'))
        if cols is not None:
            for c_ in cols:
                for k in range(int(c_.get('min')), int(c_.get('max')) + 1):
                    widths[k] = float(c_.get('width', dflt))
        need = {}
        for ref, val in cells.items():
            if val is None or val == '':
                continue
            c, r = split_ref(ref)
            cn = col2n(c)
            for (c1, r1, c2, r2) in merged:
                if c1 <= cn <= c2 and r1 <= r <= r2 and not (cn == c1 and r == r1):
                    raise ValueError('%s!%s is inside a merged range but not its top-left cell' % (sheet, ref))
            row = rows.get(r)
            if row is None:
                row = etree.Element(q('row'))
                row.set('r', str(r))
                later = [k for k in rows if k > r]
                if later:
                    rows[min(later)].addprevious(row)
                else:
                    sd.append(row)
                rows[r] = row
            cell = None
            for ce in row.findall(q('c')):
                if ce.get('r') == ref:
                    cell = ce
                    break
            if cell is None:
                cell = etree.Element(q('c'))
                cell.set('r', ref)
                after = [ce for ce in row.findall(q('c')) if col2n(split_ref(ce.get('r'))[0]) > cn]
                if after:
                    after[0].addprevious(cell)
                else:
                    row.append(cell)
                if row.get('s') and row.get('customFormat') == '1':
                    cell.set('s', row.get('s'))
            if cell.find(q('f')) is not None:
                raise ValueError('%s!%s is a formula cell' % (sheet, ref))
            if cell.get('vm') is not None:
                raise ValueError('%s!%s holds the logo (in-cell picture)' % (sheet, ref))
            for ch in list(cell):
                cell.remove(ch)
            if isinstance(val, (int, float)) and not isinstance(val, bool):
                cell.attrib.pop('t', None)
                v = etree.SubElement(cell, q('v'))
                v.text = repr(val) if isinstance(val, float) else str(val)
                continue
            text = str(val)
            cell.set('t', 'inlineStr')
            t = etree.SubElement(etree.SubElement(cell, q('is')), q('t'))
            t.text = text
            if text != text.strip() or '\n' in text:
                t.set(XML_SPACE, 'preserve')
            span = [cn, cn, r, r]
            for (c1, r1, c2, r2) in merged:
                if c1 == cn and r1 == r:
                    span = [c1, c2, r1, r2]
            if span[2] == span[3]:
                width = sum(widths.get(k, dflt) for k in range(span[0], span[1] + 1))
                lines = sum(max(1, math.ceil(len(p) / max(1.0, width * 0.9))) for p in text.split('\n'))
                need[r] = max(need.get(r, 0), lines * 12.6 + 4)
        for r_, h in need.items():
            row = rows[r_]
            cur = float(row.get('ht') or 15)
            if h > cur + 1:
                row.set('ht', '%.1f' % min(h, 409))
                row.set('customHeight', '1')
        self.parts[part] = _bytes(root)

    def clone_sheet(self, sheet, new_name, after=None):
        """Copy `sheet` to a new sheet called `new_name`, placed after `after` (default: after `sheet`)."""
        new_name = safe_sheet_name(new_name)
        if new_name in self.sheet_names():
            raise ValueError('sheet %r already exists' % new_name)
        src = self.part_of(sheet)
        new_part = self._new_name('xl/worksheets/sheet%d.xml')
        root = _xml(self.parts[src])
        for sv in root.iter(q('sheetView')):
            sv.attrib.pop('tabSelected', None)
        root.attrib.pop(q('uid', XRNS), None)
        self._put(new_part, _bytes(root))

        # sheet relationships (printer settings, drawings) – each copy gets its own parts
        src_rels = self._rels_name(src)
        if src_rels in self.parts:
            rels = _xml(self.parts[src_rels])
            for rel in rels:
                kind = rel.get('Type').rsplit('/', 1)[-1]
                target = posixpath.normpath(posixpath.join(posixpath.dirname(src), rel.get('Target')))
                if kind == 'printerSettings':
                    np_ = self._new_name('xl/printerSettings/printerSettings%d.bin')
                    self._put(np_, self.parts[target])
                    rel.set('Target', posixpath.relpath(np_, posixpath.dirname(src)))
                elif kind == 'drawing':
                    nd = self._new_name('xl/drawings/drawing%d.xml')
                    self._put(nd, self.parts[target])
                    drels = self._rels_name(target)
                    if drels in self.parts:
                        self._put(self._rels_name(nd), self.parts[drels])
                    rel.set('Target', posixpath.relpath(nd, posixpath.dirname(src)))
                    self._content_override('/' + nd, 'application/vnd.openxmlformats-officedocument.drawing+xml')
                elif rel.get('TargetMode') == 'External' or kind == 'hyperlink':
                    pass
                else:
                    raise NotImplementedError('cannot copy a sheet with a %s part' % kind)
            self._put(self._rels_name(new_part), _bytes(rels))

        # workbook.xml + its rels
        wbrels = _xml(self.parts['xl/_rels/workbook.xml.rels'])
        ids = {r.get('Id') for r in wbrels}
        k = 1
        while 'rId%d' % k in ids:
            k += 1
        rid = 'rId%d' % k
        rel = etree.SubElement(wbrels, q('Relationship', PNS))
        rel.set('Id', rid)
        rel.set('Type', WS_TYPE)
        rel.set('Target', posixpath.relpath(new_part, 'xl'))
        self.parts['xl/_rels/workbook.xml.rels'] = _bytes(wbrels)

        wb = _xml(self.parts['xl/workbook.xml'])
        sheets_el = wb.find(q('sheets'))
        sheet_els = list(sheets_el)
        anchor = after or sheet
        pos = [s.get('name') for s in sheet_els].index(anchor) + 1
        src_index = [s.get('name') for s in sheet_els].index(sheet)
        new_el = etree.Element(q('sheet'))
        new_el.set('name', new_name)
        new_el.set('sheetId', str(max(int(s.get('sheetId')) for s in sheet_els) + 1))
        new_el.set(q('id', RNS), rid)
        sheet_els[pos - 1].addnext(new_el)
        dn = wb.find(q('definedNames'))
        if dn is not None:
            copies = []
            for d in list(dn):
                lid = d.get('localSheetId')
                if lid is None:
                    continue
                lid = int(lid)
                if lid == src_index:
                    c = etree.fromstring(etree.tostring(d))
                    c.set('localSheetId', str(pos))
                    c.text = (d.text or '').replace("'%s'!" % sheet.replace("'", "''"), "'%s'!" % new_name.replace("'", "''")) \
                        .replace('%s!' % sheet, "'%s'!" % new_name)
                    copies.append(c)
                if lid >= pos:
                    d.set('localSheetId', str(lid + 1))
            for c in copies:
                dn.append(c)
        self.parts['xl/workbook.xml'] = _bytes(wb)

        self._content_override('/' + new_part, WS_CT)
        self._app_add_title(anchor, new_name)
        return new_name

    def _content_override(self, part_name, ctype):
        ct = _xml(self.parts['[Content_Types].xml'])
        if not any(o.get('PartName') == part_name for o in ct.findall(q('Override', CTNS))):
            o = etree.SubElement(ct, q('Override', CTNS))
            o.set('PartName', part_name)
            o.set('ContentType', ctype)
        if part_name.endswith('.bin') and not any(d.get('Extension') == 'bin' for d in ct.findall(q('Default', CTNS))):
            d = etree.SubElement(ct, q('Default', CTNS))
            d.set('Extension', 'bin')
            d.set('ContentType', 'application/vnd.openxmlformats-officedocument.spreadsheetml.printerSettings')
        self.parts['[Content_Types].xml'] = _bytes(ct)

    def _app_add_title(self, after_title, title):
        if 'docProps/app.xml' not in self.parts:
            return
        app = _xml(self.parts['docProps/app.xml'])
        top = app.find('{*}TitlesOfParts')
        hp = app.find('{*}HeadingPairs')
        if top is None or hp is None:
            return
        vec = top.find(q('vector', VTNS))
        items = list(vec)
        new = etree.Element(q('lpstr', VTNS))
        new.text = title
        idx = next((i for i, it in enumerate(items) if it.text == after_title), len(items) - 1)
        items[idx].addnext(new)
        vec.set('size', str(len(vec)))
        hv = hp.find(q('vector', VTNS))
        variants = list(hv)
        for i, v in enumerate(variants):
            s = v.find(q('lpstr', VTNS))
            if s is not None and s.text == 'Worksheets' and i + 1 < len(variants):
                n = variants[i + 1].find(q('i4', VTNS))
                n.text = str(int(n.text) + 1)
        self.parts['docProps/app.xml'] = _bytes(app)

    def fit_one_page(self, sheet):
        """Print the sheet on one page (rows grow when long text is filled in)."""
        part = self.part_of(sheet)
        root = _xml(self.parts[part])
        ps = root.find(q('pageSetup'))
        pr = root.find(q('sheetPr'))
        if ps is None or pr is None:
            return
        ppr = pr.find(q('pageSetUpPr'))
        if ppr is None or ppr.get('fitToPage') != '1':
            return
        ps.set('fitToHeight', '1')
        ps.set('fitToWidth', '1')
        self.parts[part] = _bytes(root)

    def set_active_first(self):
        """Open on the first sheet with only that tab selected."""
        wb = _xml(self.parts['xl/workbook.xml'])
        bv = wb.find(q('bookViews'))
        if bv is not None:
            for v in bv:
                v.set('activeTab', '0')
                v.attrib.pop('firstSheet', None)
        self.parts['xl/workbook.xml'] = _bytes(wb)
        for i, (_, p) in enumerate(self._sheets()):
            root = _xml(self.parts[p])
            for sv in root.iter(q('sheetView')):
                if i == 0:
                    sv.set('tabSelected', '1')
                else:
                    sv.attrib.pop('tabSelected', None)
            self.parts[p] = _bytes(root)

    def save(self, path):
        wbx = self.parts['xl/workbook.xml'].decode('utf8')
        if '<calcPr' in wbx and 'fullCalcOnLoad' not in wbx:
            self.parts['xl/workbook.xml'] = wbx.replace('<calcPr', '<calcPr fullCalcOnLoad="1"', 1).encode('utf8')
        with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as zo:
            for name in self.order:
                info = self.infos.get(name)
                if info is not None:
                    zo.writestr(info, self.parts[name])
                else:
                    zo.writestr(name, self.parts[name])
