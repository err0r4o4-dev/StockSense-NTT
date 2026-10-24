from __future__ import annotations

import csv
import json
import posixpath
import re
import shutil
import tempfile
import zipfile
from collections import Counter
from contextlib import contextmanager
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from pathlib import Path
from xml.etree import ElementTree as ET

from .common import Stage, digest, file_record, milli, save_json, validate_output, write_sales

NS = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
UCI_FIELDS = ['Invoice', 'StockCode', 'Description', 'Quantity', 'InvoiceDate', 'Price', 'Customer ID', 'Country']
LINEAGE_FIELDS = ['source_sheet', 'source_row', 'source_id', 'source_branch', 'sku', 'date',
                  'quantity_original', 'price_original', 'onpromotion', 'wm_yr_wk', 'sell_price',
                  'retail_unit_price_minor', 'currency', 'price_precision_status', 'status']
SOURCES = {
    'uci': {'name': 'UCI Online Retail II', 'url': 'https://archive.ics.uci.edu/dataset/502/online+retail+ii',
            'license': 'CC BY 4.0', 'currency': 'GBP', 'branch_kind': 'logical online channel; no physical branch observed'},
    'm5': {'name': 'Walmart M5 Forecasting Accuracy', 'url': 'https://www.kaggle.com/competitions/m5-forecasting-accuracy/data',
           'license': 'Competition rules/terms require authenticated verification; no redistribution assumed', 'currency': 'USD', 'branch_kind': 'original store_id'},
    'favorita': {'name': 'Corporacion Favorita Grocery Sales Forecasting', 'url': 'https://www.kaggle.com/competitions/favorita-grocery-sales-forecasting/data',
                 'license': 'Competition rules/terms require authenticated verification; no redistribution assumed', 'currency': 'USD', 'branch_kind': 'original store_nbr'},
}


def csv_rows(path: Path, required):
    with path.open(encoding='utf-8-sig', newline='') as f:
        reader = csv.DictReader(f)
        if not reader.fieldnames or len(set(reader.fieldnames)) != len(reader.fieldnames) or not set(required) <= set(reader.fieldnames):
            raise ValueError('unexpected schema: ' + path.name)
        for row in reader:
            if None in row or any(v is None for v in row.values()):
                raise ValueError('uneven CSV row: ' + path.name)
            yield row


@contextmanager
def open_workbook(raw: Path, scratch: Path):
    """Read XLSX directly or from the official outer ZIP without path extraction."""
    with zipfile.ZipFile(raw) as outer:
        if 'xl/workbook.xml' in outer.namelist():
            yield outer
        else:
            members = [n for n in outer.namelist() if n.lower().endswith('.xlsx')]
            if len(members) != 1:
                raise ValueError('expected one UCI workbook in archive')
            with tempfile.TemporaryFile(dir=scratch) as temporary:
                with outer.open(members[0]) as source:
                    shutil.copyfileobj(source, temporary)
                temporary.seek(0)
                with zipfile.ZipFile(temporary) as workbook:
                    yield workbook


def uci_rows(raw: Path, scratch: Path, profile):
    with open_workbook(raw, scratch) as z:
        shared = []
        if 'xl/sharedStrings.xml' in z.namelist():
            with z.open('xl/sharedStrings.xml') as f:
                for _, el in ET.iterparse(f, events=('end',)):
                    if el.tag == NS+'si':
                        shared.append(''.join(el.itertext()))
                        el.clear()
        workbook = ET.fromstring(z.read('xl/workbook.xml'))
        props = workbook.find(NS+'workbookPr')
        if props is not None and props.get('date1904') in ('1', 'true'):
            raise ValueError('unsupported 1904 date system')
        relationships = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
        targets = {r.get('Id'): r.get('Target') for r in relationships}
        for sheet in workbook.findall('.//'+NS+'sheet'):
            target = targets[sheet.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id')]
            member = target.lstrip('/') if target.startswith('/') else posixpath.normpath('xl/'+target)
            header, sheet_data = None, None
            with z.open(member) as f:
                for event, el in ET.iterparse(f, events=('start','end')):
                    if event == 'start' and el.tag == NS+'sheetData':
                        sheet_data = el
                    if event != 'end' or el.tag != NS+'row':
                        continue
                    cells = {}
                    for cell in el.findall(NS+'c'):
                        match = re.fullmatch(r'([A-Z]+)[0-9]+', cell.get('r', ''))
                        if not match:
                            raise ValueError('invalid XLSX cell reference')
                        col = 0
                        for letter in match[1]:
                            col = col*26 + ord(letter)-64
                        value = cell.findtext(NS+'v', '')
                        if cell.get('t') == 's':
                            value = shared[int(value)]
                        elif cell.get('t') == 'inlineStr':
                            value = ''.join(cell.find(NS+'is').itertext())
                        if cell.find(NS+'f') is not None:
                            raise ValueError('formulas are not expected in official UCI observations')
                        cells[col-1] = value
                    if header is None:
                        header = [cells.get(i, '') for i in range(max(cells)+1)]
                        if header != UCI_FIELDS:
                            raise ValueError('unexpected UCI workbook schema')
                        profile['sheets'][sheet.get('name')] = {'columns': header, 'rows': 0}
                    elif any(cells.values()):
                        profile['sheets'][sheet.get('name')]['rows'] += 1
                        yield sheet.get('name'), int(el.get('r')), {h: cells.get(i,'') for i,h in enumerate(header)}
                    el.clear()
                    if sheet_data is not None:
                        sheet_data.clear()


def uci_timestamp(value):
    if re.fullmatch(r'[0-9]+(?:\.[0-9]+)?', value):
        # The workbook's 1900 system includes Excel's historical leap-year bug.
        serial = Decimal(value)
        if serial < 61:
            raise ValueError('unexpected UCI Excel date')
        seconds = int((serial*86400).to_integral_value())
        return (datetime(1899,12,30)+timedelta(seconds=seconds)).isoformat(sep=' ')
    return datetime.fromisoformat(value).isoformat(sep=' ')


class Recorder:
    def __init__(self, source, stage, out):
        self.source, self.stage = source, stage
        self.profile = {'input_rows': 0, 'accepted_rows': 0, 'exact_duplicates': 0,
                        'negative_quantity_rows': 0, 'negative_price_rows': 0,
                        'sub_minor_price_rows': 0,
                        'cancellation_rows': 0, 'zero_quantity_rows': 0,
                        'missing': Counter(), 'exclusions': Counter(), 'sheets': {},
                        'raw_start_date': None, 'raw_end_date': None}
        self.file = (out/'metadata/lineage.csv').open('w', encoding='utf-8', newline='')
        self.writer = csv.DictWriter(self.file, fieldnames=LINEAGE_FIELDS, lineterminator='\n')
        self.writer.writeheader()
        self.returns_file = (out/'metadata/returns.csv').open('w', encoding='utf-8', newline='')
        self.returns_writer = csv.DictWriter(self.returns_file, fieldnames=LINEAGE_FIELDS, lineterminator='\n')
        self.returns_writer.writeheader()

    def inspect(self, row, quantity, day, price=None, cancellation=False):
        p = self.profile
        p['input_rows'] += 1
        for k,v in row.items():
            p['missing'][k] += not bool(v)
        if quantity is not None and quantity.is_finite():
            p['negative_quantity_rows'] += quantity < 0
            p['zero_quantity_rows'] += quantity == 0
        if price is not None and price.is_finite():
            p['negative_price_rows'] += price < 0
        p['cancellation_rows'] += cancellation
        if day:
            p['raw_start_date'] = min(p['raw_start_date'] or day, day)
            p['raw_end_date'] = max(p['raw_end_date'] or day, day)
        if p['input_rows'] % 10_000 == 0:
            self.stage.db.commit()
            print(f'{self.source}: inspected {p["input_rows"]:,} rows', flush=True)

    def record(self, lineage, reason=None):
        if reason:
            self.profile['exclusions'][reason] += 1
        else:
            self.profile['accepted_rows'] += 1
        price = decimal_or_none(lineage.get('price_original', '') or lineage.get('sell_price', ''))
        minor, precision = '', 'not_provided'
        if price is not None:
            scaled = price * 100
            if scaled == scaled.to_integral_value():
                minor, precision = str(int(scaled)), 'exact_minor_units'
            else:
                precision = 'sub_minor_precision_preserved_raw'
                self.profile['sub_minor_price_rows'] += 1
        rendered = {**lineage, 'retail_unit_price_minor': minor, 'currency': SOURCES[self.source]['currency'],
                    'price_precision_status': precision, 'status': reason or 'accepted'}
        self.writer.writerow(rendered)
        q = decimal_or_none(lineage['quantity_original'])
        if (q is not None and q < 0) or reason == 'cancellation':
            self.returns_writer.writerow(rendered)

    def close(self):
        self.file.close()
        self.returns_file.close()


def decimal_or_none(value):
    try:
        result = Decimal(value)
        return result if result.is_finite() else None
    except InvalidOperation:
        return None


def prepare_uci(raw, recorder, out):
    s, p = recorder.stage, recorder.profile
    for sheet, rownum, row in uci_rows(raw, out, p):
        q, price = decimal_or_none(row['Quantity']), decimal_or_none(row['Price'])
        try:
            timestamp = uci_timestamp(row['InvoiceDate'])
            day = timestamp[:10]
        except (ValueError, OverflowError):
            timestamp, day = '', ''
        cancel = row['Invoice'].upper().startswith('C')
        recorder.inspect(row, q, day, price, cancel)
        content = [row[k] if k != 'InvoiceDate' else timestamp for k in UCI_FIELDS]
        reason = None
        if s.seen(None, content):
            p['exact_duplicates'] += 1
            reason = 'exact_duplicate'
        elif cancel:
            reason = 'cancellation'
        elif q is not None and q < 0:
            reason = 'negative_return'
        elif not day or q is None or price is None:
            reason = 'invalid_date_or_number'
        elif not row['Invoice'] or not re.fullmatch(r'[0-9]{5}[A-Za-z]{0,2}', row['StockCode']):
            reason = 'missing_identity_or_non_merchandise'
        elif not row['Description'].strip():
            reason = 'missing_description'
        elif price <= 0:
            reason = 'nonpositive_retail_price'
        else:
            try:
                quantity = milli(str(q))
            except ValueError:
                reason = 'precision_or_quantity_limit'
        if not reason:
            s.add('online-channel', row['StockCode'], day, quantity, row['Description'].strip())
        recorder.record({'source_sheet': sheet, 'source_row': rownum, 'source_id': row['Invoice'],
                         'source_branch': 'online-channel', 'sku': row['StockCode'], 'date': day,
                         'quantity_original': row['Quantity'], 'price_original': row['Price']}, reason)


def prepare_favorita(raw, recorder, out):
    s = recorder.stage
    items = {r['item_nbr']: r for r in csv_rows(raw/'items.csv', ['item_nbr','family','class','perishable'])}
    stores = {r['store_nbr'] for r in csv_rows(raw/'stores.csv', ['store_nbr','city','state','type','cluster'])}
    for n,row in enumerate(csv_rows(raw/'train.csv', ['id','date','store_nbr','item_nbr','unit_sales','onpromotion']), 2):
        q = decimal_or_none(row['unit_sales'])
        try:
            day = date.fromisoformat(row['date']).isoformat()
            if day != row['date']:
                raise ValueError('noncanonical date')
        except ValueError:
            day = ''
        recorder.inspect(row, q, day)
        reason = None
        if not row['id']:
            reason = 'missing_source_id'
        elif s.seen(row['id'], list(row.values())):
            recorder.profile['exact_duplicates'] += 1
            reason = 'exact_duplicate'
        elif q is not None and q < 0:
            reason = 'negative_return'
        elif not day or q is None:
            reason = 'invalid_date_or_number'
        elif row['item_nbr'] not in items or row['store_nbr'] not in stores:
            reason = 'missing_item_or_store_join'
        else:
            try:
                quantity = milli(str(q))
            except ValueError:
                reason = 'precision_exceeds_milli'
        if not reason:
            sku = row['item_nbr']
            if s.db.execute('SELECT 1 FROM daily WHERE branch=? AND sku=? AND day=?', (row['store_nbr'],sku,day)).fetchone():
                raise ValueError('duplicate Favorita daily product/store/date observation')
            s.add(row['store_nbr'], sku, day, quantity, f'{items[sku]["family"]} / item {sku}', 'source_unit')
        recorder.record({'source_sheet': 'train.csv', 'source_row': n, 'source_id': row['id'],
                         'source_branch': row['store_nbr'], 'sku': row['item_nbr'], 'date': day,
                         'quantity_original': row['unit_sales'], 'onpromotion': row['onpromotion']}, reason)
    for name in ['items.csv','stores.csv','holidays_events.csv','oil.csv','transactions.csv']:
        if (raw/name).exists():
            shutil.copyfile(raw/name, out/'metadata'/name)


def prepare_m5(raw, recorder, out):
    s,p = recorder.stage,recorder.profile
    calendar = {}
    for row in csv_rows(raw/'calendar.csv', ['date','wm_yr_wk','d']):
        if row['d'] in calendar or date.fromisoformat(row['date']).isoformat() != row['date']:
            raise ValueError('duplicate or invalid M5 calendar day')
        calendar[row['d']] = row
    for row in csv_rows(raw/'sell_prices.csv', ['store_id','item_id','wm_yr_wk','sell_price']):
        price = decimal_or_none(row['sell_price'])
        if price is None or price <= 0:
            raise ValueError('invalid M5 retail price')
        s.db.execute('INSERT INTO prices VALUES(?,?,?,?)', (row['store_id'],row['item_id'],row['wm_yr_wk'],row['sell_price']))
    sales = raw/'sales_train_evaluation.csv'
    if not sales.exists():
        sales = raw/'sales_train_validation.csv'
    p['selected_training_file'] = sales.name
    p['price_join_missing_observations'] = 0
    p['price_join_missing_positive_observations'] = 0
    identity_file = (out/'metadata/product-store-identifiers.csv').open('w',encoding='utf-8',newline='')
    identity_writer = csv.writer(identity_file,lineterminator='\n')
    identity_writer.writerow(['id','item_id','dept_id','cat_id','store_id','state_id'])
    for n,row in enumerate(csv_rows(sales, ['id','item_id','dept_id','cat_id','store_id','state_id']), 2):
        branch,sku = row['store_id'],row['item_id']
        if not branch or not sku or len(sku) > 80:
            raise ValueError('invalid M5 identity')
        if s.db.execute('SELECT 1 FROM daily WHERE branch=? AND sku=? LIMIT 1', (branch,sku)).fetchone():
            identity_file.close()
            raise ValueError('duplicate M5 item/store series')
        prices = dict(s.db.execute('SELECT week,price FROM prices WHERE branch=? AND sku=?', (branch,sku)))
        if s.seen(row['id'], list(row.values())):
            raise ValueError('duplicate M5 series; choose one training file only')
        identity_writer.writerow([row[k] for k in ['id','item_id','dept_id','cat_id','store_id','state_id']])
        for column in sorted((k for k in row if re.fullmatch(r'd_[0-9]+', k)), key=lambda k:int(k[2:])):
            if column not in calendar:
                raise ValueError('missing M5 calendar join')
            day,week = calendar[column]['date'],calendar[column]['wm_yr_wk']
            q = decimal_or_none(row[column])
            if q is None or q < 0 or q != q.to_integral_value():
                identity_file.close()
                raise ValueError('M5 demand must be a nonnegative integer unit count')
            recorder.inspect({k:row[k] for k in ['item_id','dept_id','cat_id','store_id','state_id']} | {'sales_value':row[column]}, q, day)
            quantity = milli(row[column])
            price = prices.get(week, '')
            if not price:
                p['price_join_missing_observations'] += 1
                p['price_join_missing_positive_observations'] += quantity > 0
            s.add(branch, sku, day, quantity, sku)
            recorder.record({'source_sheet': sales.name, 'source_row': n, 'source_id': row['id']+':'+column,
                             'source_branch': branch, 'sku': sku, 'date': day, 'quantity_original': row[column],
                             'wm_yr_wk': week, 'sell_price': price})
    identity_file.close()
    for name in ['calendar.csv','sell_prices.csv']:
        shutil.copyfile(raw/name, out/'metadata'/name)


def input_records(source, raw):
    if source == 'uci':
        return [file_record(raw, raw.parent)]
    names = (['train.csv','items.csv','stores.csv','holidays_events.csv','oil.csv','transactions.csv'] if source == 'favorita'
             else ['sales_train_evaluation.csv' if (raw/'sales_train_evaluation.csv').exists() else 'sales_train_validation.csv','calendar.csv','sell_prices.csv'])
    return [file_record(raw/name,raw) for name in names if (raw/name).exists()]


def prepare(source: str, raw: Path, out: Path) -> dict:
    if source not in SOURCES:
        raise ValueError('unknown source')
    raw,out = raw.resolve(),out.resolve()
    if raw == out or out in raw.parents or (raw.is_dir() and raw in out.parents):
        raise ValueError('raw and output paths must be separate')
    inputs = input_records(source, raw)
    if (out/'manifest.json').exists():
        existing = json.loads((out/'manifest.json').read_text(encoding='utf-8'))
        if existing['inputs'] != inputs or existing['source_key'] != source:
            raise ValueError('input content changed; choose a new output directory')
        return validate_output(out)
    if out.exists():
        raise ValueError('output already exists without a manifest; choose a new directory')
    out.mkdir(parents=True)
    (out/'metadata').mkdir()
    scratch = out/'scratch.sqlite'
    stage = Stage(scratch)
    recorder = Recorder(source,stage,out)
    try:
        {'uci':prepare_uci,'m5':prepare_m5,'favorita':prepare_favorita}[source](raw,recorder,out)
        recorder.close()
        stage.db.commit()
        p = recorder.profile
        if p['input_rows'] != p['accepted_rows'] + sum(p['exclusions'].values()):
            raise ValueError('input reconciliation failed')
        p['daily_observations'],p['start_date'],p['end_date'] = stage.db.execute('SELECT count(*),min(day),max(day) FROM daily').fetchone()
        if not p['daily_observations']:
            raise ValueError('no accepted observations; no manifest published')
        p['products'] = stage.db.execute('SELECT count(*) FROM products').fetchone()[0]
        branches = [r[0] for r in stage.db.execute('SELECT DISTINCT branch FROM daily ORDER BY branch')]
        p['source_branches'] = branches
        with (out/'catalog.csv').open('w',encoding='utf-8',newline='') as f:
            writer = csv.writer(f,lineterminator='\n')
            writer.writerow(['sku','name','unit'])
            writer.writerows(stage.db.execute('SELECT sku,name,unit FROM products ORDER BY sku'))
        files = write_sales(out,source,stage.observations())
        continuity = stage.continuity()
        stage.db.close()
        scratch.unlink()
        artifacts = [file_record(p,out) for p in sorted(out.rglob('*')) if p.is_file()]
        report = {'format_version':1,'adapter_version':'3','source_key':source,'source':SOURCES[source],
                  'inputs':inputs,'profile':p,'continuity':continuity,'sales_files':files,'artifacts':artifacts,
                  'tenant_context':f'Dedicated demo organization for {SOURCES[source]["name"]}; never combine retailers',
                  'observations':'Historical gross positive sales after documented exclusions; no inferred zeroes',
                  'inventory_supplier_cost_purchase_orders_transfers':'Not observed; no operational records generated'}
        save_json(out/'manifest.json',report)
        return validate_output(out)
    finally:
        recorder.close()
        stage.db.close()
