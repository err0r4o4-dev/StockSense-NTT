"""Read-only verification of prepared retail artifacts in the dedicated S3 bucket."""
import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys


DATASETS = {
    'favorita': 'prepared-full-v1',
    'm5': 'prepared-v1',
    'uci': 'prepared-v3',
}


def encoded_digest(digest):
    return base64.b64encode(digest).decode('ascii')


def checksum_file(path, sizes=None):
    """Return full SHA-256 and, if supplied, S3 composite SHA-256 for exact parts."""
    full = hashlib.sha256()
    combined = hashlib.sha256()
    count = 0
    with path.open('rb') as stream:
        if sizes is None:
            while block := stream.read(1024 * 1024):
                full.update(block)
        else:
            for size in sizes:
                if size <= 0:
                    raise ValueError('Invalid S3 part size')
                part = hashlib.sha256()
                remaining = size
                while remaining:
                    block = stream.read(min(1024 * 1024, remaining))
                    if not block:
                        raise ValueError('S3 part sizes exceed local file size')
                    full.update(block)
                    part.update(block)
                    remaining -= len(block)
                combined.update(part.digest())
                count += 1
            if stream.read(1):
                raise ValueError('S3 part sizes omit local file bytes')
    composite = f'{encoded_digest(combined.digest())}-{count}' if sizes is not None else None
    return full.hexdigest(), composite


def discover(repo, dataset):
    root = repo / '.local/datasets' / dataset / DATASETS[dataset]
    manifest_path = root / 'manifest.json'
    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    expected = {record['path']: record for record in manifest['artifacts']}
    expected['manifest.json'] = {
        'bytes': manifest_path.stat().st_size,
        'sha256': hashlib.sha256(manifest_path.read_bytes()).hexdigest(),
    }
    actual = {p.relative_to(root).as_posix() for p in root.rglob('*') if p.is_file()}
    if actual != set(expected):
        raise ValueError(f'{dataset}: files differ from immutable manifest')
    records = []
    for relative, artifact in sorted(expected.items()):
        path = root / relative
        if path.is_symlink() or not path.resolve().is_relative_to(root.resolve()):
            raise ValueError(f'{dataset}: unsafe artifact path')
        records.append({
            'dataset': dataset,
            'local_path': path.relative_to(repo).as_posix(),
            'key': f'stocksense/retail/{dataset}/{DATASETS[dataset]}/{relative}',
            'bytes': artifact['bytes'],
            'sha256': artifact['sha256'],
        })
    return records


def create_clients(profile, region, workers):
    import boto3
    from botocore.config import Config
    # The CLI login provider uses its installed CRT. Export only into process
    # memory; never print or persist credentials or change the worker environment.
    completed = subprocess.run(
        ['aws', 'configure', 'export-credentials', '--profile', profile, '--format', 'process'],
        check=True, capture_output=True, text=True,
    )
    credentials = json.loads(completed.stdout)
    session = boto3.Session(
        aws_access_key_id=credentials['AccessKeyId'],
        aws_secret_access_key=credentials['SecretAccessKey'],
        aws_session_token=credentials['SessionToken'],
        region_name=region,
    )
    config = Config(max_pool_connections=workers, connect_timeout=10, read_timeout=30,
                    retries={'total_max_attempts': 4, 'mode': 'standard'})
    return session.client('s3', config=config), session.client('sts', config=config)


def part_sizes(s3, bucket, key, owner, version):
    from botocore.paginate import Paginator
    # boto3 has no generated paginator for GetObjectAttributes; use its official
    # paginator class with the modeled S3 marker fields, including >1,000 parts.
    paginator = Paginator(s3.get_object_attributes, {
        'input_token': 'PartNumberMarker',
        'output_token': 'ObjectParts.NextPartNumberMarker',
        'more_results': 'ObjectParts.IsTruncated',
        'limit_key': 'MaxParts',
        'result_key': 'ObjectParts.Parts',
    }, s3.meta.service_model.operation_model('GetObjectAttributes'))
    sizes = []
    for page in paginator.paginate(Bucket=bucket, Key=key, ExpectedBucketOwner=owner,
                                   VersionId=version, ObjectAttributes=['ObjectParts'],
                                   PaginationConfig={'PageSize': 1000}):
        for part in page.get('ObjectParts', {}).get('Parts', []):
            if part['PartNumber'] != len(sizes) + 1:
                raise ValueError(f'Noncontiguous S3 multipart boundaries: {key}')
            sizes.append(part['Size'])
    if not sizes:
        raise ValueError(f'Missing S3 multipart boundaries: {key}')
    return sizes


def verify_one(s3, repo, bucket, owner, record):
    path = repo / record['local_path']
    head = s3.head_object(Bucket=bucket, Key=record['key'],
                          ExpectedBucketOwner=owner, ChecksumMode='ENABLED')
    if path.stat().st_size != record['bytes'] or head['ContentLength'] != record['bytes']:
        raise ValueError(f"Byte mismatch: {record['key']}")
    if head.get('ServerSideEncryption') != 'AES256' or not head.get('VersionId'):
        raise ValueError(f"Encryption/version missing: {record['key']}")
    remote = head.get('ChecksumSHA256')
    if not remote:
        raise ValueError(f"SHA-256 checksum missing: {record['key']}")
    sizes = None
    if head.get('ChecksumType') == 'COMPOSITE':
        sizes = part_sizes(s3, bucket, record['key'], owner, head['VersionId'])
    full, composite = checksum_file(path, sizes)
    if full != record['sha256']:
        raise ValueError(f"Local immutable artifact hash mismatch: {record['key']}")
    expected = composite if sizes else encoded_digest(bytes.fromhex(full))
    if remote != expected:
        raise ValueError(f"S3 SHA-256 mismatch: {record['key']}")
    return {**record, 'version_id': head['VersionId'], 's3_checksum_sha256': remote,
            'checksum_type': head.get('ChecksumType', 'FULL_OBJECT'), 'status': 'PASS'}


def verify(args, repo):
    records = [r for name in (DATASETS if args.dataset == 'all' else [args.dataset])
               for r in discover(repo, name)]
    s3, sts = create_clients(args.profile, args.region, args.workers)
    if sts.get_caller_identity()['Account'] != args.expected_account:
        raise ValueError('Unexpected AWS account')
    if args.bucket != f'stocksense-retail-datasets-{args.expected_account}-{args.region}':
        raise ValueError('Only the dedicated retail dataset bucket is supported')
    results = []
    started = datetime.now(timezone.utc)
    with ThreadPoolExecutor(max_workers=args.workers) as executor:
        for result in executor.map(
            lambda record: verify_one(s3, repo, args.bucket, args.expected_account, record), records,
        ):
            results.append(result)
            if len(results) % 1000 == 0:
                print(f'Verified {len(results)}/{len(records)} objects', flush=True)
    report = {
        'schema': 'stocksense.retail.s3-artifact-verification.v1', 'status': 'PASS',
        'started_at_utc': started.isoformat(),
        'finished_at_utc': datetime.now(timezone.utc).isoformat(),
        'bucket': args.bucket, 'region': args.region, 'account': args.expected_account,
        'files': len(results), 'bytes': sum(r['bytes'] for r in results),
        'multipart_files': sum(r['checksum_type'] == 'COMPOSITE' for r in results),
        'aws_mutations': 0, 'objects': results,
    }
    with args.output.open('x', encoding='utf-8') as stream:
        json.dump(report, stream, indent=2)
        stream.write('\n')
    print(json.dumps({k: v for k, v in report.items() if k != 'objects'}, indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dataset', choices=['all', *DATASETS], default='all')
    parser.add_argument('--bucket', required=True)
    parser.add_argument('--expected-account', required=True)
    parser.add_argument('--region', default='ap-southeast-1')
    parser.add_argument('--profile', default='stocksense-datasets')
    parser.add_argument('--workers', type=int, choices=range(1, 65), default=32)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    repo = Path(__file__).resolve().parents[1]
    if args.output.exists():
        parser.error('Output already exists; choose a new immutable evidence filename')
    args.output.parent.mkdir(parents=True, exist_ok=True)
    os.environ.setdefault('AWS_CONFIG_FILE', str(repo / '.local/aws/config'))
    os.environ.setdefault('AWS_SHARED_CREDENTIALS_FILE', str(repo / '.local/aws/credentials'))
    try:
        verify(args, repo)
        return 0
    except Exception as error:
        # SDK errors and validation messages contain no exported credential data.
        print(f'{type(error).__name__}: {error}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
