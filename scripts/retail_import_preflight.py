"""Offline plans and bounded CSV previews. This module has no API/network client."""
from __future__ import annotations

import argparse
import csv
from datetime import date, datetime, timezone
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import re
import tempfile
from uuid import UUID

from retail_datasets.common import MAX_QUANTITY, SALES_FIELDS


def json_bytes(value):
    return (json.dumps(value, ensure_ascii=False, allow_nan=False, sort_keys=True,
                       separators=(',', ':')) + '\n').encode('utf-8')


def bounded_read(path, limit):
    with path.open('rb') as handle:
        data = handle.read(limit + 1)
    if len(data) > limit:
        raise ValueError('file exceeds byte limit: ' + path.name)
    return data


def load_json(data):
    def pairs(items):
        result = {}
        for key, value in items:
            if key in result:
                raise ValueError('duplicate JSON key')
            result[key] = value
        return result
    def invalid(_):
        raise ValueError('nonfinite JSON value')
    result = json.loads(data.decode('utf-8'), object_pairs_hook=pairs, parse_constant=invalid)
    if not isinstance(result, dict):
        raise ValueError('expected a JSON object')
    return result


def local_path(root, name):
    if not isinstance(name, str) or not name or '\\' in name or ':' in name:
        raise ValueError('unsafe artifact path')
    part = PurePosixPath(name)
    if part.is_absolute() or '..' in part.parts or part.as_posix() != name or part == PurePosixPath('.'):
        raise ValueError('unsafe artifact path')
    path = root.joinpath(*part.parts).resolve()
    if not path.is_relative_to(root) or path == root:
        raise ValueError('artifact path escapes prepared root')
    return path


def positive_integer(value, label, maximum=None):
    if type(value) is not int or value < 1 or (maximum is not None and value > maximum):
        raise ValueError('invalid ' + label)
    return value


def day(value):
    if not isinstance(value, str) or date.fromisoformat(value).isoformat() != value:
        raise ValueError('date must be YYYY-MM-DD')
    if value > datetime.now(timezone.utc).date().isoformat():
        raise ValueError('future observation date')
    return value


def csv_rows(data, fields):
    try:
        reader = csv.reader(io.StringIO(data.decode('utf-8-sig'), newline=''), strict=True)
        if next(reader, None) != fields:
            raise ValueError('unexpected CSV column schema')
        for values in reader:
            if len(values) != len(fields):
                raise ValueError('uneven CSV row')
            yield dict(zip(fields, values))
    except (csv.Error, UnicodeDecodeError) as exc:
        raise ValueError('invalid UTF-8 CSV') from exc


def checked_bytes(root, record, limit):
    data = bounded_read(local_path(root, record['path']), limit)
    if len(data) != record['bytes'] or hashlib.sha256(data).hexdigest() != record['sha256']:
        raise ValueError('artifact bytes/hash mismatch: ' + record['path'])
    return data


def prepared(root, check_sizes=False):
    root = Path(root).resolve()
    raw = bounded_read(local_path(root, 'manifest.json'), 32 * 1024 * 1024)
    manifest = load_json(raw)
    if manifest.get('format_version') != 1 or manifest.get('adapter_version') != '3':
        raise ValueError('unsupported prepared manifest version')
    if manifest.get('source_key') not in ('favorita', 'm5', 'uci'):
        raise ValueError('unknown isolated dataset source')
    if not isinstance(manifest.get('source'), dict) or not isinstance(manifest.get('profile'), dict):
        raise ValueError('missing source/profile provenance')
    profile = manifest['profile']
    start, end = day(profile['start_date']), day(profile['end_date'])
    if start > end:
        raise ValueError('invalid profile date range')
    artifacts = {}
    for record in manifest['artifacts']:
        path = local_path(root, record['path'])
        if record['path'] in artifacts:
            raise ValueError('duplicate artifact path')
        if type(record.get('bytes')) is not int or record['bytes'] < 0 or not re.fullmatch('[0-9a-f]{64}', record.get('sha256', '')):
            raise ValueError('invalid artifact metadata')
        if check_sizes and (not path.is_file() or path.stat().st_size != record['bytes']):
            raise ValueError('artifact file size mismatch: ' + record['path'])
        artifacts[record['path']] = record
    sales, branches, count = {}, {}, 0
    for record in manifest['sales_files']:
        name = record['path']
        local_path(root, name)
        if name in sales:
            raise ValueError('duplicate sales path')
        if not name.startswith('sales/') or not name.endswith('.csv'):
            raise ValueError('invalid sales path')
        if name not in artifacts or any(record[k] != artifacts[name][k] for k in ('bytes', 'sha256')):
            raise ValueError('sales/artifact disagreement')
        positive_integer(record['bytes'], 'CSV bytes', 1048576)
        positive_integer(record['rows'], 'CSV rows', 10000)
        branch = record['source_branch']
        if not isinstance(branch, str) or not branch:
            raise ValueError('missing original source branch')
        if manifest['source_key'] == 'uci' and branch != 'online-channel':
            raise ValueError('UCI must retain its logical online channel')
        summary = branches.setdefault(branch, {'files': 0, 'rows': 0, 'bytes': 0})
        for key, value in (('files', 1), ('rows', record['rows']), ('bytes', record['bytes'])):
            summary[key] += value
        count += record['rows']
        sales[name] = record
    if not sales or count != profile['daily_observations']:
        raise ValueError('manifest observation count mismatch')
    if sorted(branches) != sorted(profile['source_branches']) or len(set(profile['source_branches'])) != len(profile['source_branches']):
        raise ValueError('manifest original-store count mismatch')
    catalog_record = artifacts.get('catalog.csv')
    if catalog_record is None:
        raise ValueError('missing catalog artifact')
    catalog = {}
    for row in csv_rows(checked_bytes(root, catalog_record, 16 * 1024 * 1024), ['sku', 'name', 'unit']):
        sku = row['sku']
        if not sku or len(sku) > 80 or not row['name'] or not row['unit'] or sku in catalog:
            raise ValueError('invalid or duplicate catalog SKU')
        catalog[sku] = row
        if len(catalog) > 100000:
            raise ValueError('catalog row limit exceeded')
    if len(catalog) != profile['products']:
        raise ValueError('catalog product count mismatch')
    return root, manifest, hashlib.sha256(raw).hexdigest(), sales, branches, catalog


def csv_document(fields, rows):
    handle = io.StringIO(newline='')
    writer = csv.writer(handle, lineterminator='\n')
    writer.writerow(fields)
    writer.writerows(rows)
    return handle.getvalue().encode('utf-8')


def publish(root, output, files):
    """Publish an immutable directory; reruns accept only identical bytes."""
    output = Path(output).resolve()
    if output.is_relative_to(root) or root.is_relative_to(output):
        raise ValueError('output must be separate from prepared artifacts')
    if output.exists():
        if not output.is_dir() or {p.name for p in output.iterdir()} != set(files):
            raise ValueError('existing output differs; choose a new output directory')
        for name, content in files.items():
            path = output / name
            if path.is_symlink() or not path.is_file() or path.stat().st_size != len(content) or path.read_bytes() != content:
                raise ValueError('existing output differs; choose a new output directory')
        return
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.retail-preflight-', dir=output.parent) as scratch:
        staging = Path(scratch) / 'result'
        staging.mkdir()
        for name, content in files.items():
            (staging / name).write_bytes(content)
        staging.rename(output)


def plan(root, output):
    root, manifest, binding, sales, branches, catalog = prepared(root, check_sizes=True)
    report = {'format_version': 1, 'source_key': manifest['source_key'], 'source': manifest['source'],
              'manifest_sha256': binding, 'sales_files': len(sales),
              'observations': sum(r['rows'] for r in sales.values()), 'products': len(catalog),
              'source_branches': branches, 'start_date': manifest['profile']['start_date'],
              'end_date': manifest['profile']['end_date'], 'quality': 'MANIFEST_AND_SIZES_PASS',
              'content_hash_scope': 'catalog.csv only; sales content requires bounded preview or prior full validation',
              'mapping': 'BLOCKED', 'operational_writes': 0,
              'blockers': ['Saved source-specific organization, branch and exact SKU/product UUID references required',
                           'Approved target and explicit reviewed import approval required'],
              'source_label_suggestion': manifest['source_key'] + ' historical observations',
              'missing_sales_rows_are_zero': False}
    files = {'plan.json': json_bytes(report),
             'queue.jsonl': b''.join(json_bytes(sales[k]) for k in sorted(sales)),
             'branch-map.csv': csv_document(['source_key', 'source_branch', 'branch_id'],
                 ([manifest['source_key'], branch, ''] for branch in sorted(branches))),
             'product-map.csv': csv_document(['source_key', 'sku', 'name', 'unit', 'product_id'],
                 ([manifest['source_key'], sku, catalog[sku]['name'], catalog[sku]['unit'], ''] for sku in sorted(catalog)))}
    publish(root, output, files)
    return report


def uuid(value):
    if not isinstance(value, str):
        raise ValueError('saved UUID reference required')
    try:
        parsed = UUID(value)
    except ValueError as exc:
        raise ValueError('invalid saved UUID reference') from exc
    if parsed.int == 0 or str(parsed) != value:
        raise ValueError('canonical nonnil saved UUID reference required')
    return value


def resolve(snapshot, manifest, binding, branches, catalog, source_branch, skus):
    if snapshot.get('format_version') != 1 or snapshot.get('source_key') != manifest['source_key'] or snapshot.get('manifest_sha256') != binding:
        raise ValueError('reference snapshot source/manifest binding mismatch')
    org = uuid(snapshot['organization']['id'])
    branch_page, product_page = snapshot['branches'], snapshot['products']
    if branch_page.get('organization_id') != org or branch_page.get('complete') is not True or product_page.get('complete') is not True:
        raise ValueError('complete organization-scoped reference snapshots required')
    branch_ids = set()
    for row in branch_page['items']:
        value = uuid(row['id'])
        if value in branch_ids:
            raise ValueError('duplicate branch reference')
        branch_ids.add(value)
    mapping = snapshot['branch_map']
    used = set()
    for original, value in mapping.items():
        uuid(value)
        if original not in branches or value not in branch_ids or value in used:
            raise ValueError('invalid or aliased original-store branch mapping')
        used.add(value)
    if source_branch not in mapping:
        raise ValueError('missing saved branch mapping')
    products, ids = {}, set()
    for row in product_page['items']:
        value = uuid(row['id'])
        if row.get('organization_id') != org:
            raise ValueError('product snapshot organization mismatch')
        sku = row['sku']
        if not isinstance(sku, str) or not sku or sku in products or value in ids:
            raise ValueError('duplicate or invalid exact SKU/product reference')
        products[sku] = row
        ids.add(value)
    resolved = {}
    for sku in skus:
        row = products.get(sku)
        if row is None or row.get('unit') != catalog[sku]['unit'] or 'archived_at' not in row or row['archived_at'] is not None:
            raise ValueError('missing exact active SKU or original unit mismatch')
        resolved[sku] = row['id']
    return org, mapping[source_branch], resolved


def preview(root, file, output, references=None, source_label=None):
    root, manifest, binding, sales, branches, catalog = prepared(root)
    if file not in sales:
        raise ValueError('preview file must be an exact manifest sales path')
    record = sales[file]
    data = checked_bytes(root, record, 1048576)
    rows, seen, skus, total, zeros = [], set(), set(), 0, 0
    for row in csv_rows(data, SALES_FIELDS):
        if len(rows) >= 10000:
            raise ValueError('CSV row limit exceeded')
        sku, current = row['sku'], day(row['date'])
        if sku not in catalog:
            raise ValueError('unknown exact catalog SKU')
        if not manifest['profile']['start_date'] <= current <= manifest['profile']['end_date']:
            raise ValueError('observation date outside manifest range')
        if not re.fullmatch('[0-9]{1,13}', row['quantity_milli']):
            raise ValueError('quantity_milli must be a bounded nonnegative integer')
        quantity = int(row['quantity_milli'])
        if quantity > MAX_QUANTITY:
            raise ValueError('quantity_milli exceeds API maximum')
        original = [manifest['source_key'], record['source_branch'], sku, current]
        key = json.dumps(original, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
        expected = manifest['source_key'] + ':v1:' + hashlib.sha256(key).hexdigest()
        if row['source_id'] != expected:
            raise ValueError('source_id does not match original source/store/SKU/date')
        if expected in seen:
            raise ValueError('duplicate source_id/observation')
        seen.add(expected)
        skus.add(sku)
        rows.append({**row, 'quantity_milli': quantity})
        total += quantity
        zeros += quantity == 0
    if len(rows) != record['rows']:
        raise ValueError('CSV row count does not match manifest')
    report = {'format_version': 1, 'source_key': manifest['source_key'], 'manifest_sha256': binding,
              'file': record, 'quality': 'PASS', 'mapping': 'BLOCKED', 'rows': len(rows),
              'products': len(skus), 'quantity_milli_total': total, 'zero_rows': zeros,
              'start_date': min(r['date'] for r in rows), 'end_date': max(r['date'] for r in rows),
              'duplicate_check_scope': 'selected file only', 'content_hash_scope': ['catalog.csv', file],
              'missing_days_filled': 0, 'operational_writes': 0,
              'blockers': ['Saved source-specific organization/branch/product references are unavailable']}
    files = {}
    if references is not None:
        if not isinstance(source_label, str) or not source_label.strip() or len(source_label) > 200:
            raise ValueError('import source label must contain 1–200 characters')
        org, branch, products = resolve(references, manifest, binding, branches, catalog, record['source_branch'], skus)
        body = {'source': source_label, 'rows': [
            {'source_id': r['source_id'], 'branch_id': branch, 'product_id': products[r['sku']],
             'date': r['date'], 'quantity_milli': r['quantity_milli']} for r in rows]}
        payload = json_bytes(body)
        if len(payload) > 2 * 1024 * 1024:
            raise ValueError('serialized import request exceeds 2 MiB')
        files['payload.json'] = payload
        report.update(mapping='SNAPSHOT_ONLY', organization_id=org, branch_id=branch,
                      payload_bytes=len(payload), payload_sha256=hashlib.sha256(payload).hexdigest(),
                      reference_snapshot_sha256=hashlib.sha256(json_bytes(references)).hexdigest(),
                      blockers=['Snapshot does not prove saved identities or current API authority; refresh and review before any approved import'])
    files['preview.json'] = json_bytes(report)
    publish(root, output, files)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    planner = commands.add_parser('plan', help='reconcile all manifest entries and local file sizes')
    reviewer = commands.add_parser('preview', help='validate one bounded CSV; never submit')
    for command in (planner, reviewer):
        command.add_argument('--prepared', type=Path, required=True)
        command.add_argument('--output', type=Path, required=True)
    reviewer.add_argument('--file', required=True, help='exact relative manifest sales path')
    reviewer.add_argument('--references', type=Path, help='trusted saved-API reference snapshot')
    reviewer.add_argument('--source-label')
    args = parser.parse_args()
    try:
        if args.command == 'plan':
            report = plan(args.prepared, args.output)
        else:
            references = load_json(bounded_read(args.references, 16 * 1024 * 1024)) if args.references else None
            report = preview(args.prepared, args.file, args.output, references, args.source_label)
        print(json_bytes(report).decode('utf-8'), end='')
        return 2 if args.command == 'preview' and report['mapping'] == 'BLOCKED' else 0
    except (ValueError, OSError, KeyError, TypeError) as exc:
        # Do not echo input values or reference/auth contents in failure output.
        message = str(exc) if isinstance(exc, ValueError) and not isinstance(exc, (UnicodeError, json.JSONDecodeError)) else type(exc).__name__
        print(json_bytes({'quality': 'FAIL', 'error': message, 'operational_writes': 0}).decode('utf-8'), end='')
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
