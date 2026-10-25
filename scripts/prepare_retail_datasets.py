"""Prepare or validate local files only. This command never calls StockSense APIs."""
import argparse
import json
from pathlib import Path

from retail_datasets.common import validate_output
from retail_datasets.sources import prepare


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command',required=True)
    build = sub.add_parser('prepare')
    build.add_argument('--source',choices=['uci','m5','favorita'],required=True)
    build.add_argument('--raw',type=Path,required=True)
    build.add_argument('--output',type=Path,required=True)
    check = sub.add_parser('validate')
    check.add_argument('--output',type=Path,required=True)
    evaluation = sub.add_parser('evaluate')
    evaluation.add_argument('--prepared',type=Path,required=True)
    evaluation.add_argument('--output',type=Path,required=True)
    args = parser.parse_args()
    if args.command == 'evaluate':
        from retail_datasets.evaluation import evaluate_prepared
        report = evaluate_prepared(args.prepared,args.output)
        print(json.dumps(report,ensure_ascii=False,indent=2))
        return
    report = prepare(args.source,args.raw,args.output) if args.command == 'prepare' else validate_output(args.output)
    print(json.dumps({'source':report['source_key'],'profile':report['profile'],'continuity':report['continuity'],
                      'sales_files':len(report['sales_files'])},ensure_ascii=False,indent=2))


if __name__ == '__main__':
    main()
