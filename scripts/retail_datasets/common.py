from __future__ import annotations

import csv
import hashlib
import io
import json
import re
import sqlite3
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path
from urllib.parse import quote

MAX_QUANTITY = 1_000_000_000_000
SALES_FIELDS = ['source_id', 'sku', 'date', 'quantity_milli']


def milli(value: str) -> int:
    """Exact decimal conversion. Nonrepresentable source values are quarantined."""
    try:
        scaled = Decimal(str(value)) * 1000
        if not scaled.is_finite() or scaled < 0 or scaled > MAX_QUANTITY or scaled != scaled.to_integral_value():
            raise ValueError('quantity is outside exact integer thousandths')
        return int(scaled)
    except InvalidOperation as exc:
        raise ValueError('invalid decimal quantity') from exc


def digest(path: Path) -> str:
    h = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def save_json(path: Path, value: object):
    path.write_text(json.dumps(value, ensure_ascii=False, allow_nan=False, sort_keys=True, indent=2) + '\n', encoding='utf-8')


def file_record(path: Path, root: Path) -> dict:
    return {'path': path.relative_to(root).as_posix(), 'bytes': path.stat().st_size, 'sha256': digest(path)}


def csv_bytes(values) -> bytes:
    f = io.StringIO(newline='')
    csv.writer(f, lineterminator='\n').writerow(values)
    return f.getvalue().encode('utf-8')


def write_sales(root: Path, source: str, rows, max_bytes=1_048_576, max_rows=4000) -> list[dict]:
    """Rows are branch/sku/day/quantity, ordered by branch then day and SKU."""
    if not 1 <= max_rows <= 10_000 or not 64 <= max_bytes <= 1_048_576:
        raise ValueError('invalid file limits')
    records, current, buffer, count, part = [], None, bytearray(), 0, 0

    def flush():
        if not count:
            return
        path = root / 'sales' / quote(current, safe='') / f'sales-{part:05d}.csv'
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(buffer)
        records.append({**file_record(path, root), 'rows': count, 'source_branch': current})

    for branch, sku, day, quantity in rows:
        day = str(day)
        if date.fromisoformat(day).isoformat() != day or day > datetime.now(timezone.utc).date().isoformat():
            raise ValueError('invalid or future observation date')
        if not sku or len(sku) > 80 or type(quantity) is not int or not 0 <= quantity <= MAX_QUANTITY:
            raise ValueError('invalid sales observation')
        key = json.dumps([source, branch, sku, day], ensure_ascii=False, separators=(',', ':')).encode('utf-8')
        source_id = f'{source}:v1:{hashlib.sha256(key).hexdigest()}'
        line = csv_bytes([source_id, sku, day, quantity])
        header = csv_bytes(SALES_FIELDS)
        if len(header) + len(line) > max_bytes:
            raise ValueError('one row exceeds file byte limit')
        if branch != current or count >= max_rows or len(buffer) + len(line) > max_bytes:
            flush()
            part = part + 1 if branch == current else 1
            current, buffer, count = branch, bytearray(header), 0
        buffer.extend(line)
        count += 1
    flush()
    return records


class Stage:
    """SQLite is a task-owned local scratch database, never StockSense PostgreSQL."""
    def __init__(self, path: Path):
        self.db = sqlite3.connect(path)
        self.db.executescript('''
            PRAGMA journal_mode=OFF;
            PRAGMA synchronous=OFF;
            CREATE TABLE daily(branch TEXT,sku TEXT,day TEXT,q INTEGER NOT NULL,
              PRIMARY KEY(branch,sku,day)) WITHOUT ROWID;
            CREATE TABLE products(sku TEXT PRIMARY KEY,name TEXT,unit TEXT) WITHOUT ROWID;
            CREATE TABLE seen(key TEXT PRIMARY KEY,digest TEXT) WITHOUT ROWID;
            CREATE TABLE prices(branch TEXT,sku TEXT,week TEXT,price TEXT,
              PRIMARY KEY(branch,sku,week)) WITHOUT ROWID;
        ''')

    def seen(self, key, content):
        h = hashlib.sha256(json.dumps(content, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()
        previous = self.db.execute('SELECT digest FROM seen WHERE key=?', (key or h,)).fetchone()
        if previous:
            if previous[0] != h:
                raise ValueError('conflicting duplicate source identifier')
            return True
        self.db.execute('INSERT INTO seen VALUES(?,?)', (key or h, h))
        return False

    def add(self, branch, sku, day, quantity, name, unit='unit'):
        self.db.execute('INSERT INTO daily VALUES(?,?,?,?) ON CONFLICT(branch,sku,day) DO UPDATE SET q=q+excluded.q', (branch, sku, day, quantity))
        # Lexical minimum is stable across source row order; not a current catalog claim.
        self.db.execute('INSERT INTO products VALUES(?,?,?) ON CONFLICT(sku) DO UPDATE SET name=min(name,excluded.name)', (sku, name[:200], unit))

    def observations(self):
        return self.db.execute('SELECT branch,sku,day,q FROM daily ORDER BY branch,day,sku')

    def continuity(self):
        total, eligible, longest, runs, prior_key, prior_day, run = 0, 0, 0, 0, None, None, 0
        for branch, sku, day in self.db.execute('SELECT branch,sku,day FROM daily ORDER BY branch,sku,day'):
            key, current = (branch, sku), date.fromisoformat(day)
            if key != prior_key or (current - prior_day).days != 1:
                if run:
                    runs += 1
                    eligible += run >= 28
                    longest = max(longest, run)
                if key != prior_key:
                    total += 1
                run = 0
            run += 1
            prior_key, prior_day = key, current
        if run:
            runs += 1
            eligible += run >= 28
            longest = max(longest, run)
        return {'product_branch_series': total, 'observed_contiguous_runs': runs,
                'eligible_runs_28_days': eligible, 'longest_observed_run_days': longest,
                'missing_days_filled': 0}


def validate_output(out: Path) -> dict:
    report = json.loads((out/'manifest.json').read_text(encoding='utf-8'))
    for artifact in report['artifacts']:
        p = out / artifact['path']
        if not p.is_file() or p.stat().st_size != artifact['bytes'] or digest(p) != artifact['sha256']:
            raise ValueError('artifact content changed: ' + artifact['path'])
    seen = sqlite3.connect(':memory:')
    seen.execute('CREATE TABLE ids(id TEXT PRIMARY KEY)')
    count = 0
    for artifact in report['sales_files']:
        p = out/artifact['path']
        if p.stat().st_size > 1_048_576:
            raise ValueError('sales file exceeds 1 MiB')
        with p.open(encoding='utf-8', newline='') as f:
            reader = csv.DictReader(f)
            if reader.fieldnames != SALES_FIELDS:
                raise ValueError('unexpected sales schema')
            rows = 0
            for row in reader:
                if None in row or not row['source_id'] or len(row['source_id']) > 200 or not row['sku'] or len(row['sku']) > 80:
                    raise ValueError('invalid identity or row width')
                if not re.fullmatch(r'[0-9]+', row['quantity_milli']) or int(row['quantity_milli']) > MAX_QUANTITY:
                    raise ValueError('invalid quantity')
                if date.fromisoformat(row['date']).isoformat() != row['date'] or row['date'] > datetime.now(timezone.utc).date().isoformat():
                    raise ValueError('invalid date')
                seen.execute('INSERT INTO ids VALUES(?)', (row['source_id'],))
                rows += 1
            if not 1 <= rows <= 10_000 or rows != artifact['rows']:
                raise ValueError('invalid sales row count')
            count += rows
    seen.close()
    if count != report['profile']['daily_observations']:
        raise ValueError('daily row count does not reconcile')
    return report
