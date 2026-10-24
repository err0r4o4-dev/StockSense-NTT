import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createBundle, validateBundle, publishBundle, evaluateScan, waitForScan } from './publish-staging-backend.mjs';

const sha = '69ca4ed6a92df84e6f0c6df0644f99c4da31e9c2';
const options = { sourceSha: sha, runId: '123456', attempt: '1', component: 'api' };
const bytes = Buffer.from('PK\x03\x04verified-build-fixture');
async function fixture(t, component = 'api') {
  const directory = await mkdtemp(join(tmpdir(), 'stocksense-backend-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, component === 'api' ? 'bootstrap.zip' : `${component}.tar`), bytes);
  await createBundle(directory, { ...options, component });
  return directory;
}
const digest = 'sha256:' + 'a'.repeat(64);
function cloud({ account = '163362228763', version = 'immutable-v1', corrupt = false, high = 0 } = {}) {
  const objects = new Map();
  const calls = [];
  const run = async (program, args, extra = {}) => {
    calls.push([program, ...args]);
    if (program === 'docker') {
      if (args[0] === 'image') return [{ Id: digest, Os: 'linux', Architecture: 'amd64' }];
      return '';
    }
    const [service, operation] = args;
    if (service === 'sts') return { Account: account };
    const value = (name) => args[args.indexOf(name) + 1];
    if (service === 's3api' && operation === 'put-object') {
      assert.equal(value('--if-none-match'), '*');
      const key = value('--key');
      if (objects.has(key)) throw new Error('PreconditionFailed');
      objects.set(key, await readFile(value('--body')));
      return { VersionId: version };
    }
    if (service === 's3api' && operation === 'head-object') {
      const body = objects.get(value('--key'));
      return { VersionId: version, ContentLength: body.length,
        ChecksumSHA256: corrupt ? 'wrong' : createHash('sha256').update(body).digest('base64') };
    }
    if (operation === 'describe-repositories') return { repositories: [{ imageTagMutability: 'IMMUTABLE', imageScanningConfiguration: { scanOnPush: true } }] };
    if (operation === 'get-login-password') return 'test-password';
    if (operation === 'describe-images') return { imageDetails: [{ imageDigest: digest }] };
    if (operation === 'describe-image-scan-findings') return {
      imageScanStatus: { status: 'COMPLETE' }, imageScanFindings: { findingSeverityCounts: { HIGH: high }, imageScanCompletedAt: '2026-10-24T00:00:00Z' },
    };
    throw new Error(`Unexpected boundary: ${program} ${service} ${operation}`);
  };
  return { run, calls, objects };
}

test('validates a real artifact hash and binds the bundle to the requested source/run/component', async (t) => {
  const directory = await fixture(t);
  const bundle = await validateBundle(directory, options);
  assert.equal(bundle.file.sha256, 'e7a0ae243c49ce9ddcc14f5838f4fd748d460a7e3eb793f69f86d678b046e1ae');
  await assert.rejects(validateBundle(directory, { ...options, sourceSha: 'b'.repeat(40) }), /identity/i);
  await assert.rejects(validateBundle(directory, { ...options, runId: '654321' }), /identity/i);
  await assert.rejects(validateBundle(directory, { ...options, component: 'worker' }), /identity|unexpected bundle/i);
});
test('rejects tampered bytes, extra secret files and unsafe release identifiers before AWS access', async (t) => {
  const directory = await fixture(t);
  await writeFile(join(directory, 'bootstrap.zip'), Buffer.from('tampered'));
  await assert.rejects(validateBundle(directory, options), /hash|integrity/i);
  await writeFile(join(directory, 'bootstrap.zip'), bytes);
  await writeFile(join(directory, '.env'), 'private');
  await assert.rejects(validateBundle(directory, options), /unexpected/i);
  await assert.rejects(createBundle(directory, { ...options, runId: '../123' }), /identifier/i);
  await assert.rejects(createBundle(directory, { ...options, sourceSha: 'develop' }), /identifier/i);
});
test('wrong AWS account cannot publish anything', async (t) => {
  const directory = await fixture(t);
  const remote = cloud({ account: '111122223333' });
  await assert.rejects(publishBundle(directory, options, remote.run), /account/i);
  assert.equal(remote.objects.size, 0);
  assert.equal(remote.calls.length, 1);
});
test('API publication records a verified S3 version and never deploys or overwrites an artifact', async (t) => {
  const directory = await fixture(t);
  const remote = cloud();
  const result = await publishBundle(directory, options, remote.run);
  assert.equal(result.deployed, false);
  assert.equal(result.status, 'PREPARED');
  assert.equal(result.artifact.versionId, 'immutable-v1');
  assert.equal(result.artifact.key, `staging-releases/${sha}/123456-1/api/bootstrap.zip`);
  assert.equal(remote.objects.size, 2);
  assert.equal(JSON.parse([...remote.objects.values()][1]).sourceSha, sha);
  await assert.rejects(publishBundle(await fixture(t), options, remote.run), /PreconditionFailed/);
});
test('unversioned or mismatching storage cannot produce a successful release report', async (t) => {
  const directory = await fixture(t);
  await assert.rejects(publishBundle(directory, options, cloud({ version: 'null' }).run), /version/i);
  await assert.rejects(publishBundle(directory, options, cloud({ corrupt: true }).run), /integrity|checksum/i);
});
test('scan gate rejects HIGH/CRITICAL and inconclusive responses', () => {
  const scan = (status, counts) => ({ imageScanStatus: { status }, imageScanFindings: { findingSeverityCounts: counts } });
  assert.equal(evaluateScan(scan('COMPLETE', {})), true);
  assert.equal(evaluateScan(scan('COMPLETE', { MEDIUM: 2 })), true);
  for (const response of [scan('COMPLETE', { HIGH: 1 }), scan('COMPLETE', { CRITICAL: 1 }), scan('PENDING', {}), scan('FAILED', {}), scan('UNSUPPORTED_IMAGE', {}), scan('COMPLETE'), scan('COMPLETE', { HIGH: -1 }), scan('COMPLETE', { HIGH: '0' })]) {
    assert.equal(evaluateScan(response), false);
  }
});
test('scan initialization retries are bounded and do not hide authorization failures', async () => {
  let calls = 0;
  const complete = { imageScanStatus: { status: 'COMPLETE' }, imageScanFindings: { findingSeverityCounts: {} } };
  assert.equal(await waitForScan(async () => {
    if (++calls === 1) throw Object.assign(new Error('not initialized'), { awsErrorCode: 'ScanNotFoundException' });
    return complete;
  }, async () => {}, 3), complete);
  assert.equal(calls, 2);
  calls = 0;
  const pending = await waitForScan(async () => { calls++; return { imageScanStatus: { status: 'PENDING' } }; }, async () => {}, 3);
  assert.equal(calls, 3);
  assert.equal(evaluateScan(pending), false);
  await assert.rejects(waitForScan(async () => { throw new Error('AccessDenied'); }, async () => {}, 3), /AccessDenied/);
});
test('vulnerable image is recorded as rejected and cannot be reported as deployable', async (t) => {
  const directory = await fixture(t, 'worker');
  const remote = cloud({ high: 3 });
  await assert.rejects(publishBundle(directory, { ...options, component: 'worker' }, remote.run), /scan.*reject/i);
  const report = JSON.parse(await readFile(join(directory, 'result.json'), 'utf8'));
  assert.equal(report.status, 'REJECTED');
  assert.equal(report.deployed, false);
  assert.equal(report.artifact.digest, digest);
  assert.equal(report.scan.counts.HIGH, 3);
});
