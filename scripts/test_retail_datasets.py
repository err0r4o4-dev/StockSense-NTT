"""Local fixtures contain invented test data, never operational observations."""
import csv
import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

from retail_datasets.common import milli, write_sales
from retail_datasets.sources import prepare


def csv_file(path, fields, rows):
    with path.open('w', encoding='utf-8', newline='') as f:
        w = csv.writer(f)
        w.writerow(fields)
        w.writerows(rows)


def workbook(path, rows):
    headers = ['Invoice', 'StockCode', 'Description', 'Quantity', 'InvoiceDate', 'Price', 'Customer ID', 'Country']
    xml = ['<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>']
    for n, row in enumerate([headers] + rows, 1):
        cells = ''.join(f'<c r="{chr(65+i)}{n}" t="inlineStr"><is><t>{escape(str(v))}</t></is></c>' for i, v in enumerate(row))
        xml.append(f'<row r="{n}">{cells}</row>')
    xml.append('</sheetData></worksheet>')
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr('xl/workbook.xml', '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Year 2009-2010" sheetId="1" r:id="rId1"/></sheets></workbook>')
        z.writestr('xl/_rels/workbook.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet"/></Relationships>')
        z.writestr('xl/worksheets/sheet1.xml', ''.join(xml))


class RetailPreparationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)

    def tearDown(self):
        self.temp.cleanup()

    def test_decimal_conversion_never_rounds_fractional_sales(self):
        self.assertEqual(milli('1.234'), 1234)
        self.assertEqual(milli('0'), 0)
        for value in ['0.0001', '-1', 'NaN', 'Infinity', '1000000001']:
            with self.subTest(value=value), self.assertRaises(ValueError):
                milli(value)

    def test_sales_files_obey_utf8_byte_and_row_limits_without_losing_rows(self):
        rows = [('ร้าน', '00123', '2010-01-01', 1000), ('ร้าน', '00123', '2010-01-02', 0), ('ร้าน', '00123', '2010-01-03', 2000)]
        files = write_sales(self.root, 'uci', rows, max_bytes=155, max_rows=2)
        actual = []
        for record in files:
            p = self.root / record['path']
            self.assertLessEqual(p.stat().st_size, 155)
            with p.open(encoding='utf-8', newline='') as f:
                parsed = list(csv.DictReader(f))
            self.assertLessEqual(len(parsed), 2)
            actual.extend(parsed)
        self.assertEqual([r['quantity_milli'] for r in actual], ['1000', '0', '2000'])
        self.assertEqual(len({r['source_id'] for r in actual}), 3)
        self.assertEqual(actual[0]['sku'], '00123')

    def test_uci_excludes_duplicates_cancellations_and_refunds_but_keeps_missing_customer(self):
        raw = self.root / 'retail.xlsx'
        valid = ['500001', '00123', 'Gift', 2, '2009-12-01 10:00:00', '1.25', '', 'UK']
        workbook(raw, [valid, valid, ['C500002', '00123', 'Gift', -1, '2009-12-01 11:00:00', '1.25', '', 'UK'], ['500003', '00123', 'Gift', -2, '2009-12-02 11:00:00', '1.25', '', 'UK'], ['500004', '00123', 'Gift', 3, '2009-12-03 11:00:00', '1.30', '', 'UK']])
        out = self.root / 'out'
        report = prepare('uci', raw, out)
        self.assertEqual(report['profile']['input_rows'], 5)
        self.assertEqual(report['profile']['accepted_rows'], 2)
        self.assertEqual(report['profile']['exact_duplicates'], 1)
        self.assertEqual(report['profile']['negative_quantity_rows'], 2)
        self.assertEqual(report['profile']['missing']['Customer ID'], 5)
        rows = self.sales(out)
        self.assertEqual([(r['date'], r['quantity_milli']) for r in rows], [('2009-12-01', '2000'), ('2009-12-03', '3000')])
        self.assertNotIn('Customer', (out / 'metadata/lineage.csv').read_text(encoding='utf-8'))
        with (out/'metadata/returns.csv').open(encoding='utf-8',newline='') as f:
            self.assertEqual(len(list(csv.DictReader(f))), 2)
        self.assertEqual(report['continuity']['eligible_runs_28_days'], 0)
        self.assertEqual(prepare('uci', raw, out), report)
        raw.write_bytes(raw.read_bytes() + b'changed')
        with self.assertRaisesRegex(ValueError, 'input.*changed'):
            prepare('uci', raw, out)

    def test_empty_input_is_not_published_as_a_prepared_dataset(self):
        raw = self.root/'empty.xlsx'
        workbook(raw, [])
        with self.assertRaisesRegex(ValueError, 'no accepted observations'):
            prepare('uci',raw,self.root/'out')

    def test_fractional_m5_units_are_rejected_even_when_milli_representable(self):
        raw = self.root/'raw'
        raw.mkdir()
        csv_file(raw/'sales_train_evaluation.csv', ['id','item_id','dept_id','cat_id','store_id','state_id','d_1'], [['FOOD_1_CA_1','FOOD_1','FOOD','FOODS','CA_1','CA','0.5']])
        csv_file(raw/'calendar.csv', ['date','wm_yr_wk','d'], [['2011-01-29','11101','d_1']])
        csv_file(raw/'sell_prices.csv', ['store_id','item_id','wm_yr_wk','sell_price'], [['CA_1','FOOD_1','11101','2.50']])
        with self.assertRaisesRegex(ValueError, 'M5.*integer'):
            prepare('m5',raw,self.root/'out')

    def test_favorita_preserves_promotion_and_separates_fractional_returns_and_gaps(self):
        raw = self.root / 'raw'
        raw.mkdir()
        csv_file(raw/'train.csv', ['id','date','store_nbr','item_nbr','unit_sales','onpromotion'], [[1,'2017-01-01',1,123,'1.234','True'],[2,'2017-01-03',1,123,'-0.5','False'],[3,'2017-01-04',1,123,'0.0001',''],[4,'2017-01-05',1,123,'0','False']])
        csv_file(raw/'items.csv', ['item_nbr','family','class','perishable'], [[123,'FOOD',1,0]])
        csv_file(raw/'stores.csv', ['store_nbr','city','state','type','cluster'], [[1,'Quito','Pichincha','D',1]])
        out = self.root/'out'
        report = prepare('favorita', raw, out)
        self.assertEqual([r['quantity_milli'] for r in self.sales(out)], ['1234','0'])
        self.assertEqual(report['profile']['negative_quantity_rows'], 1)
        self.assertEqual(report['profile']['exclusions']['precision_exceeds_milli'], 1)
        self.assertIn('True', (out/'metadata/lineage.csv').read_text(encoding='utf-8'))
        self.assertEqual(report['continuity']['eligible_runs_28_days'], 0)

    def test_m5_joins_calendar_and_store_item_week_price_and_preserves_observed_zero(self):
        raw = self.root/'raw'
        raw.mkdir()
        csv_file(raw/'sales_train_evaluation.csv', ['id','item_id','dept_id','cat_id','store_id','state_id','d_1','d_2'], [['FOOD_1_CA_1_evaluation','FOOD_1','FOOD','FOODS','CA_1','CA',0,2]])
        csv_file(raw/'calendar.csv', ['date','wm_yr_wk','d','event_name_1'], [['2011-01-29','11101','d_1',''],['2011-01-30','11102','d_2','Event']])
        csv_file(raw/'sell_prices.csv', ['store_id','item_id','wm_yr_wk','sell_price'], [['CA_1','FOOD_1','11102','2.50']])
        out = self.root/'out'
        report = prepare('m5', raw, out)
        self.assertEqual([r['quantity_milli'] for r in self.sales(out)], ['0','2000'])
        self.assertEqual(report['profile']['price_join_missing_observations'], 1)
        self.assertEqual(report['profile']['price_join_missing_positive_observations'], 0)
        with (out/'metadata/lineage.csv').open(encoding='utf-8',newline='') as f:
            lineage = list(csv.DictReader(f))
        self.assertEqual(lineage[1]['sell_price'], '2.50')
        self.assertEqual(lineage[1]['retail_unit_price_minor'], '250')
        self.assertEqual(lineage[1]['currency'], 'USD')

    def test_uci_preserves_sub_penny_prices_without_rounding_or_discarding_demand(self):
        raw=self.root/'retail.xlsx'
        workbook(raw, [['500001','00123','Gift',2,'2009-12-01 10:00:00','1.255','','UK']])
        out=self.root/'out'
        report=prepare('uci',raw,out)
        self.assertEqual(report['profile']['accepted_rows'],1)
        with (out/'metadata/lineage.csv').open(encoding='utf-8',newline='') as f:
            row=next(csv.DictReader(f))
        self.assertEqual(row['price_original'],'1.255')
        self.assertEqual(row['retail_unit_price_minor'],'')
        self.assertEqual(row['price_precision_status'],'sub_minor_precision_preserved_raw')

    def test_modified_output_is_rejected_on_reuse(self):
        raw=self.root/'retail.xlsx'
        workbook(raw, [['500001','00123','Gift',2,'2009-12-01 10:00:00','1.25','','UK']])
        out=self.root/'out'
        prepare('uci',raw,out)
        next((out/'sales').rglob('*.csv')).write_text('corrupted',encoding='utf-8')
        with self.assertRaisesRegex(ValueError, 'artifact.*changed'):
            prepare('uci',raw,out)

    def test_favorita_rejects_different_source_ids_for_the_same_daily_observation(self):
        raw=self.root/'raw'
        raw.mkdir()
        csv_file(raw/'train.csv', ['id','date','store_nbr','item_nbr','unit_sales','onpromotion'], [[1,'2017-01-01',1,123,1,'True'],[2,'2017-01-01',1,123,2,'True']])
        csv_file(raw/'items.csv', ['item_nbr','family','class','perishable'], [[123,'FOOD',1,0]])
        csv_file(raw/'stores.csv', ['store_nbr','city','state','type','cluster'], [[1,'Quito','Pichincha','D',1]])
        with self.assertRaisesRegex(ValueError,'duplicate Favorita daily'):
            prepare('favorita',raw,self.root/'out')

    def sales(self, out):
        result=[]
        for p in sorted((out/'sales').rglob('*.csv')):
            with p.open(encoding='utf-8',newline='') as f: result.extend(csv.DictReader(f))
        return result


if __name__ == '__main__':
    unittest.main()
