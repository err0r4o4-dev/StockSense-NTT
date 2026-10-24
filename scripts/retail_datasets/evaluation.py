"""Observed-date evaluation using the existing worker, without network or PostgreSQL."""
from __future__ import annotations

import csv
import json
import sqlite3
import sys
from importlib.metadata import version
from datetime import date, datetime, timezone
from pathlib import Path

from .common import digest, save_json, validate_output, write_sales


def select_runs(rows, limit=3):
    """Choose one longest run per SKU/branch, ranked by coverage then identifiers.

    Input is ordered by branch, SKU and day. No quantity is used for selection.
    """
    best, run, key, previous = {}, [], None, None

    def keep():
        if run and len(run) > len(best.get(key, [])):
            best[key] = list(run)

    for branch,sku,day,q in rows:
        current_key,current = (branch,sku),date.fromisoformat(day)
        if key != current_key or (current-previous).days != 1:
            keep()
            run = []
        key,previous = current_key,current
        run.append({'date':day,'quantity_milli':q})
    keep()
    selected = sorted(best.items(),key=lambda item:(-len(item[1]),item[0]))[:limit]
    return [{'source_branch':key[0],'sku':key[1],'series':series} for key,series in selected]


def temporal_split(series, holdout=7):
    if len(series) <= holdout:
        raise ValueError('not enough observed days for a temporal holdout')
    return series[:-holdout],series[-holdout:]


def measured_metrics(predictions, actuals):
    if len(predictions) != len(actuals) or not actuals:
        raise ValueError('predictions and actuals must align')
    error,total = sum(abs(a-p) for p,a in zip(predictions,actuals)),sum(actuals)
    mae = error/len(actuals)
    return {'mae_milli':mae,'mae_units':mae/1000,'wape':error/total if total else None}


def evaluate_prepared(prepared: Path, output: Path, limit=3):
    # Load the actual repository worker; no alternate model or mock responses.
    worker = Path(__file__).resolve().parents[2]/'services/ai-worker/src'
    sys.path.insert(0,str(worker))
    from ai_worker.forecasting import MIN_TRAINING_DAYS, chronological_evaluate, forecast
    from ai_worker.schema import ForecastRequest

    manifest = validate_output(prepared)
    output.mkdir(parents=True,exist_ok=False)
    dbpath = output/'selection.sqlite'
    db = sqlite3.connect(dbpath)
    db.execute('CREATE TABLE observations(branch TEXT,sku TEXT,day TEXT,q INTEGER,PRIMARY KEY(branch,sku,day)) WITHOUT ROWID')
    for artifact in manifest['sales_files']:
        with (prepared/artifact['path']).open(encoding='utf-8',newline='') as f:
            db.executemany('INSERT INTO observations VALUES(?,?,?,?)',
                           ((artifact['source_branch'],r['sku'],r['date'],int(r['quantity_milli'])) for r in csv.DictReader(f)))
    selected = select_runs(db.execute('SELECT branch,sku,day,q FROM observations ORDER BY branch,sku,day'),limit)
    results = []
    evaluated_at = datetime.now(timezone.utc).isoformat(timespec='seconds').replace('+00:00','Z')
    for index,chosen in enumerate(selected,1):
        series = chosen['series']
        if len(series) < 8:
            results.append({**chosen,'status':'SKIP','reason':'Fewer than eight contiguous observed days; seven-day holdout unavailable'})
            continue
        # Reserve a fresh outer holdout before the worker performs internal selection.
        # Cap training to the worker's 3660-observation contract without changing dates.
        training,holdout = temporal_split(series[-3667:])
        request = ForecastRequest.model_validate({'series':training,'horizon_days':7})
        response = forecast(request,generated_at=evaluated_at)
        if [p.date for p in response.points] != [p['date'] for p in holdout]:
            raise ValueError('outer holdout dates do not align')
        save_json(output/f'worker-request-{index}.json',request.model_dump(mode='json'))
        predictions = [p.quantity_milli for p in response.points]
        actuals = [p['quantity_milli'] for p in holdout]
        result = {'source_branch':chosen['source_branch'],'sku':chosen['sku'],'status':'PASS',
                  'observed_run_days':len(series),'training_start':training[0]['date'],'training_end':training[-1]['date'],
                  'training_days':len(training),'holdout':holdout,'worker_response':response.model_dump(mode='json'),
                  'outer_holdout_metrics':measured_metrics(predictions,actuals),
                  'lightgbm_selection':'executed' if len(training)>=MIN_TRAINING_DAYS else 'SKIP: fewer than 28 contiguous training days'}
        if len(training)>=MIN_TRAINING_DAYS:
            comparison = chronological_evaluate(training+holdout)
            result['outer_candidate_metrics'] = {
                'seasonal_naive':measured_metrics(comparison.baseline_predictions,comparison.actuals),
                'lightgbm':measured_metrics(comparison.lightgbm_predictions,comparison.actuals)}
        results.append(result)
    demo = output/'demo-import'
    demo.mkdir()
    keys = {(r['source_branch'],r['sku']) for r in selected}
    # Small SKU-mode review files retain the same IDs as the full preparation.
    sample = [row for row in db.execute('SELECT branch,sku,day,q FROM observations ORDER BY branch,day,sku') if (row[0],row[1]) in keys]
    sample_files = write_sales(demo,manifest['source_key'],sample)
    wanted = {r['sku'] for r in selected}
    with (prepared/'catalog.csv').open(encoding='utf-8',newline='') as f, (demo/'catalog-review.csv').open('w',encoding='utf-8',newline='') as out:
        reader = csv.DictReader(f)
        writer = csv.DictWriter(out,fieldnames=reader.fieldnames,lineterminator='\n')
        writer.writeheader()
        writer.writerows(row for row in reader if row['sku'] in wanted)
    db.close()
    dbpath.unlink()
    report = {'data_kind':'observed','source_key':manifest['source_key'],'source_manifest_sha256':digest(prepared/'manifest.json'),
              'worker_source_sha256':{name:digest(worker/'ai_worker'/name) for name in ['forecasting.py','schema.py']},
              'runtime':{'python':sys.version,'dependencies':{name:version(name) for name in ['lightgbm','numpy','pandas','pydantic','scikit-learn']}},
              'evaluated_at':evaluated_at,'selection':'Longest contiguous observed run per product/branch; rank by coverage then original identifiers, no demand-volume ranking',
              'holdout_days':7,'results':results,'demo_sales_files':sample_files,
              'limitations':['Coverage-selected historical sample, not a random sample or evidence of live forecasting skill.',
                             'No missing dates were filled. Training never receives outer holdout observations.',
                             'Worker internal metrics and separately measured outer holdout metrics are distinct.',
                             'Operational API rejects stale historical data; no live forecast or operational acceptance is claimed.']}
    save_json(output/'report.json',report)
    # These are reviewable scenario specifications, not API bodies or stock records.
    scenarios = []
    for chosen in selected:
        recent = chosen['series'][-7:]
        total = sum(p['quantity_milli'] for p in recent)
        daily = max(1000, (total+len(recent)-1)//len(recent))
        scenarios.append({'sku':chosen['sku'],'source_branch':chosen['source_branch'],
                          'historical_observed_basis':{'start':recent[0]['date'],'end':recent[-1]['date'],'daily_mean_milli':total/len(recent)},
                          'synthetic_assumptions':{'daily_scenario_demand_milli':daily,'safety_stock_milli':daily,
                            'stockout':{'on_hand_milli':0,'reserved_milli':0,'arrivals':[]},
                            'overstock':{'on_hand_milli':daily*90,'reserved_milli':0,'arrivals':[]},
                            'transfer':{'source_available_milli':daily*60,'destination_available_milli':0,'proposed_quantity_milli':daily*7,'lead_time_days':1,'transport_cost_minor':500,
                                        'locations':'Two hypothetical locations only; no physical branches were observed in UCI. Same-retailer demo only.'},
                            'purchase':{'proposed_quantity_milli':((daily*14+999)//1000)*1000,'unit_cost_minor':100,'currency':manifest['source']['currency'],'lead_time_days':5,'moq_milli':1000,'pack_milli':1000,'supplier':'Hypothetical demo supplier'}},
                          'execution':'Offline scenario specification only; actual tenant/product/branch/location/supplier UUIDs and explicit approval required before any writes'})
    save_json(output/'synthetic-scenarios.json',{'data_kind':'synthetic','operationally_executed':False,'scenarios':scenarios})
    return report
