"""Local preflight contract regressions; fixtures never contact an API."""
import copy
import csv
from datetime import date, timedelta
import hashlib
import importlib
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


ORG = '12345678-1234-4234-8234-123456789abc'
BRANCH = '22345678-1234-4234-8234-123456789abc'
PRODUCT = '32345678-1234-4234-8234-123456789abc'


class ImportPreflightTests(unittest.TestCase):
    def setUp(self):
        self.assertIsNotNone(importlib.util.find_spec('retail_import_preflight'),
                             'The offline preflight CLI has not been implemented')
        self.tool = importlib.import_module('retail_import_preflight')
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / 'prepared'
        self.root.mkdir()
        self.out = self.root.parent / 'output'
        self.rows = [self.row('001', '2017-01-01', '1250'),
                     self.row('001', '2017-01-02', '0')]
        self.file = 'sales/1/sales-00001.csv'
        self.write_fixture()

    def row(self, sku, day, quantity):
        # Independent fixture expression, not a production helper.
        key = json.dumps(['favorita', '1', sku, day], separators=(',', ':')).encode()
        return ['favorita:v1:' + hashlib.sha256(key).hexdigest(), sku, day, quantity]

    def record(self, path):
        data = (self.root / path).read_bytes()
        return {'path': path, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()}

    def write_fixture(self):
        (self.root / 'catalog.csv').write_text('sku,name,unit\n001,Original item,source_unit\n', encoding='utf-8')
        self.write_csv()
        record = self.record(self.file)
        self.manifest = {
            'format_version': 1, 'adapter_version': '3', 'source_key': 'favorita',
            'source': {'name': 'Favorita', 'url': 'https://www.kaggle.com/competitions/favorita-grocery-sales-forecasting', 'license': 'Competition terms'},
            'profile': {'products': 1, 'daily_observations': len(self.rows),
                        'source_branches': ['1'], 'start_date': '2017-01-01', 'end_date': '2017-01-02'},
            'sales_files': [{**record, 'rows': len(self.rows), 'source_branch': '1'}],
            'artifacts': [self.record('catalog.csv'), record],
            'continuity': {'missing_days_filled': 0},
        }
        self.save_manifest()

    def write_csv(self):
        path = self.root / self.file
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open('w', newline='', encoding='utf-8') as handle:
            writer = csv.writer(handle, lineterminator='\n')
            writer.writerow(['source_id', 'sku', 'date', 'quantity_milli'])
            writer.writerows(self.rows)

    def save_manifest(self):
        (self.root / 'manifest.json').write_text(json.dumps(self.manifest), encoding='utf-8')

    def rebind_csv(self):
        rec = self.record(self.file)
        self.manifest['sales_files'][0].update(rec, rows=len(self.rows))
        self.manifest['artifacts'][1] = rec
        self.manifest['profile']['daily_observations'] = len(self.rows)
        self.save_manifest()

    def snapshot(self):
        return {'format_version': 1, 'source_key': 'favorita',
                'manifest_sha256': hashlib.sha256((self.root / 'manifest.json').read_bytes()).hexdigest(),
                'organization': {'id': ORG, 'name': 'Historical Favorita'},
                'branches': {'organization_id': ORG, 'complete': True,
                             'items': [{'id': BRANCH, 'code': 'FAV-1', 'name': 'Original store 1'}]},
                'products': {'complete': True, 'items': [
                    {'id': PRODUCT, 'organization_id': ORG, 'sku': '001',
                     'unit': 'source_unit', 'archived_at': None}]},
                'branch_map': {'1': BRANCH}}

    def test_plan_reconciles_rows_and_keeps_uuid_templates_empty(self):
        report = self.tool.plan(self.root, self.out)
        self.assertEqual((report['sales_files'], report['observations'], report['products']), (1, 2, 1))
        queue = [json.loads(x) for x in (self.out / 'queue.jsonl').read_text().splitlines()]
        self.assertEqual(queue[0]['path'], self.file)
        self.assertEqual(queue[0]['source_branch'], '1')
        with (self.out / 'branch-map.csv').open(newline='') as f:
            self.assertEqual(list(csv.DictReader(f))[0]['branch_id'], '')
        with (self.out / 'product-map.csv').open(newline='') as f:
            product = list(csv.DictReader(f))[0]
            self.assertEqual((product['sku'], product['product_id']), ('001', ''))

    def test_plan_rerun_is_identical_and_refuses_changed_output(self):
        self.tool.plan(self.root, self.out)
        before = {p.name: p.read_bytes() for p in self.out.iterdir()}
        self.tool.plan(self.root, self.out)
        self.assertEqual(before, {p.name: p.read_bytes() for p in self.out.iterdir()})
        (self.out / 'queue.jsonl').write_text('user work', encoding='utf-8')
        with self.assertRaisesRegex(ValueError, 'existing output'):
            self.tool.plan(self.root, self.out)
        self.assertEqual((self.out / 'queue.jsonl').read_text(), 'user work')

    def test_plan_rejects_manifest_count_mismatch(self):
        self.manifest['profile']['daily_observations'] = 3
        self.save_manifest()
        with self.assertRaisesRegex(ValueError, 'observation count'):
            self.tool.plan(self.root, self.out)
        self.assertFalse(self.out.exists())

    def test_plan_rejects_unsafe_paths_and_output_inside_prepared(self):
        for bad in ('../secret.csv', 'C:/secret.csv', '/secret.csv', 'sales\\1.csv'):
            with self.subTest(path=bad):
                self.manifest['sales_files'][0]['path'] = bad
                self.save_manifest()
                with self.assertRaises(ValueError):
                    self.tool.plan(self.root, self.out)
        self.manifest['sales_files'][0]['path'] = self.file
        self.save_manifest()
        with self.assertRaisesRegex(ValueError, 'prepared'):
            self.tool.plan(self.root, self.root / 'output')

    def test_plan_rejects_duplicate_manifest_paths_and_artifact_disagreement(self):
        original = copy.deepcopy(self.manifest)
        self.manifest['sales_files'].append(copy.deepcopy(self.manifest['sales_files'][0]))
        self.save_manifest()
        with self.assertRaisesRegex(ValueError, 'duplicate'):
            self.tool.plan(self.root, self.out)
        self.manifest = original
        self.manifest['artifacts'][1]['sha256'] = 'f' * 64
        self.save_manifest()
        with self.assertRaisesRegex(ValueError, 'artifact'):
            self.tool.plan(self.root, self.out)

    def test_plan_rejects_catalog_hash_tampering(self):
        (self.root / 'catalog.csv').write_text('sku,name,unit\n002,Altered item,source_unit\n', encoding='utf-8')
        with self.assertRaises(ValueError):
            self.tool.plan(self.root, self.out)

    def test_preview_without_references_reports_quality_but_writes_no_payload(self):
        report = self.tool.preview(self.root, self.file, self.out)
        self.assertEqual((report['quality'], report['mapping'], report['rows']), ('PASS', 'BLOCKED', 2))
        self.assertEqual(report['quantity_milli_total'], 1250)
        self.assertEqual(report['zero_rows'], 1)
        self.assertEqual((report['start_date'], report['end_date']), ('2017-01-01', '2017-01-02'))
        self.assertFalse((self.out / 'payload.json').exists())

    def test_preview_resolves_snapshot_without_network_or_changing_raw(self):
        before = (self.root / self.file).read_bytes()
        report = self.tool.preview(self.root, self.file, self.out, self.snapshot(), 'Favorita historical')
        self.assertEqual(report['mapping'], 'SNAPSHOT_ONLY')
        body = json.loads((self.out / 'payload.json').read_text('utf-8'))
        self.assertEqual(body['source'], 'Favorita historical')
        self.assertEqual(body['rows'][0], {'source_id': self.rows[0][0], 'branch_id': BRANCH,
                         'product_id': PRODUCT, 'date': '2017-01-01', 'quantity_milli': 1250})
        self.assertEqual(body['rows'][1]['quantity_milli'], 0)
        self.assertEqual((self.root / self.file).read_bytes(), before)

    def test_preview_rejects_changed_bytes_before_parsing(self):
        path = self.root / self.file
        path.write_bytes(path.read_bytes().replace(b'1250', b'1251'))
        with self.assertRaisesRegex(ValueError, 'hash'):
            self.tool.preview(self.root, self.file, self.out)

    def test_preview_rejects_noncanonical_dates_quantities_and_source_ids(self):
        cases = [(0, 'invented'), (1, '1'), (2, '2017-02-30'), (2, '2999-01-01'),
                 (3, '-1'), (3, '1.25'), (3, '1000000000001'), (3, '1e3')]
        original = copy.deepcopy(self.rows)
        for column, value in cases:
            with self.subTest(column=column, value=value):
                self.rows = copy.deepcopy(original)
                self.rows[0][column] = value
                self.write_csv()
                self.rebind_csv()
                with self.assertRaises(ValueError):
                    self.tool.preview(self.root, self.file, self.out)

    def test_preview_rejects_duplicate_observations(self):
        self.rows[1] = self.rows[0][:]
        self.write_csv()
        self.rebind_csv()
        with self.assertRaisesRegex(ValueError, 'duplicate'):
            self.tool.preview(self.root, self.file, self.out)

    def test_preview_rejects_invalid_utf8_schema_and_file_limits(self):
        for data in (b'\xff', b'sku,date,quantity_milli\n001,2017-01-01,1\n', b'x' * 1048577):
            with self.subTest(size=len(data)):
                (self.root / self.file).write_bytes(data)
                self.rebind_csv()
                with self.assertRaises(ValueError):
                    self.tool.preview(self.root, self.file, self.out)

    def test_preview_rejects_too_many_rows(self):
        self.manifest['sales_files'][0]['rows'] = 10001
        self.manifest['profile']['daily_observations'] = 10001
        self.save_manifest()
        with self.assertRaises(ValueError):
            self.tool.preview(self.root, self.file, self.out)

    def large_csv(self, count):
        self.rows = [self.row('001', (date(1990, 1, 1) + timedelta(days=i)).isoformat(), '1')
                     for i in range(count)]
        self.write_csv()
        self.rebind_csv()
        self.manifest['profile'].update(start_date='1990-01-01', end_date='2017-06-01')
        self.save_manifest()

    def test_preview_enforces_actual_row_count_even_if_manifest_understates_it(self):
        self.large_csv(10001)
        self.manifest['sales_files'][0]['rows'] = 10000
        self.manifest['profile']['daily_observations'] = 10000
        self.save_manifest()
        with self.assertRaisesRegex(ValueError, 'row limit'):
            self.tool.preview(self.root, self.file, self.out)

    def test_preview_rejects_json_expansion_beyond_api_limit(self):
        self.large_csv(10000)
        with self.assertRaisesRegex(ValueError, '2 MiB'):
            self.tool.preview(self.root, self.file, self.out, self.snapshot(), 'Favorita historical')
        self.assertFalse(self.out.exists())

    def test_preview_rejects_understated_manifest_rows(self):
        self.manifest['sales_files'][0]['rows'] = 1
        self.manifest['profile']['daily_observations'] = 1
        self.save_manifest()
        with self.assertRaisesRegex(ValueError, 'row count'):
            self.tool.preview(self.root, self.file, self.out)

    def test_preview_blocked_rerun_cannot_reuse_old_resolved_payload(self):
        self.tool.preview(self.root, self.file, self.out, self.snapshot(), 'Favorita historical')
        before = (self.out / 'payload.json').read_bytes()
        with self.assertRaisesRegex(ValueError, 'existing output'):
            self.tool.preview(self.root, self.file, self.out)
        self.assertEqual((self.out / 'payload.json').read_bytes(), before)

    def test_snapshot_rejects_cross_tenant_nil_uuid_stale_binding_and_missing_sku(self):
        for kind in ('tenant', 'branch_tenant', 'nil', 'binding', 'source', 'sku', 'unit', 'archived', 'incomplete'):
            snap = self.snapshot()
            if kind == 'tenant': snap['products']['items'][0]['organization_id'] = BRANCH
            if kind == 'branch_tenant': snap['branches']['organization_id'] = BRANCH
            if kind == 'nil': snap['products']['items'][0]['id'] = '00000000-0000-0000-0000-000000000000'
            if kind == 'binding': snap['manifest_sha256'] = '0' * 64
            if kind == 'source': snap['source_key'] = 'm5'
            if kind == 'sku': snap['products']['items'][0]['sku'] = '1'
            if kind == 'unit': snap['products']['items'][0]['unit'] = 'case'
            if kind == 'archived': snap['products']['items'][0]['archived_at'] = '2026-01-01T00:00:00Z'
            if kind == 'incomplete': snap['products']['complete'] = False
            with self.subTest(kind=kind), self.assertRaises(ValueError):
                self.tool.preview(self.root, self.file, self.out, snap, 'Historical Favorita')
        self.assertFalse(self.out.exists())

    def test_snapshot_rejects_duplicate_product_and_branch_aliases(self):
        snap = self.snapshot()
        snap['products']['items'].append(copy.deepcopy(snap['products']['items'][0]))
        with self.assertRaisesRegex(ValueError, 'duplicate'):
            self.tool.preview(self.root, self.file, self.out, snap, 'Historical Favorita')
        snap = self.snapshot()
        snap['branch_map']['2'] = BRANCH
        with self.assertRaises(ValueError):
            self.tool.preview(self.root, self.file, self.out, snap, 'Historical Favorita')

    def test_resolved_preview_requires_nonblank_bounded_label(self):
        for label in ('', '   ', 'x' * 201):
            with self.subTest(label_length=len(label)), self.assertRaises(ValueError):
                self.tool.preview(self.root, self.file, self.out, self.snapshot(), label)

    def test_cli_blocked_exit_is_distinct_from_quality_failure(self):
        script = Path(self.tool.__file__)
        result = subprocess.run([sys.executable, str(script), 'preview', '--prepared', str(self.root),
                                 '--file', self.file, '--output', str(self.out)], capture_output=True, text=True)
        self.assertEqual(result.returncode, 2, result.stderr)
        self.assertEqual(json.loads(result.stdout)['mapping'], 'BLOCKED')
        self.assertNotIn('Traceback', result.stderr)


if __name__ == '__main__':
    unittest.main()
