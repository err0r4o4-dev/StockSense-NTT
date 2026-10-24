import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm, symlink } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { collectRelease, deployRelease, validateTarget, verifyRelease } from './deploy-staging-web.mjs';

const target = {
  accountId: '163362228763', region: 'ap-southeast-1',
  bucket: 'stocksensestagingfoundation-frontend23d93c55-te7b3dhs2qia',
  distributionId: 'E2QS545PZR8JG2', origin: 'https://d2j4h8wckxlww0.cloudfront.net',
};
const sha = 'a'.repeat(40);
const exec = promisify(execFile);

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'stocksense-web-release-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'assets'));
  await mkdir(path.join(root, 'brand'));
  await writeFile(path.join(root, 'assets/index-AbCd1234.js'), 'console.log("release");');
  await writeFile(path.join(root, 'brand/mark.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  await writeFile(path.join(root, 'index.html'), '<!doctype html><script src="/assets/index-AbCd1234.js"></script><img src="/brand/mark.svg">');
  return root;
}

function awsBoundary(overrides = {}) {
  const calls = [];
  const run = async (args) => {
    calls.push(args);
    if (args[0] === 'sts') return { Account: target.accountId };
    if (args[0] === 'cloudfront' && args[1] === 'get-distribution') return { Distribution: {
      ARN: `arn:aws:cloudfront::${target.accountId}:distribution/${target.distributionId}`,
      DomainName: new URL(target.origin).hostname,
      DistributionConfig: { Enabled: true, Origins: { Items: [{ DomainName: `${target.bucket}.s3.${target.region}.amazonaws.com` }] } },
    } };
    if (args[1] === 'create-invalidation') return { Invalidation: { Id: 'INVALIDATION1' } };
    if (args[1] === 'head-object') {
      const key = args[args.indexOf('--key') + 1];
      if (overrides.failHead === key) throw new Error('S3 verification failed');
      return overrides.head?.(key) ?? {};
    }
    return {};
  };
  return { calls, run };
}

test('rejects unsafe targets and non-commit source references', async (t) => {
  assert.throws(() => validateTarget({ ...target, accountId: '*' }), /account/i);
  assert.throws(() => validateTarget({ ...target, bucket: 'another-bucket/prefix' }), /bucket/i);
  assert.throws(() => validateTarget({ ...target, origin: 'http://localhost' }), /origin/i);
  const root = await fixture(t);
  await assert.rejects(collectRelease(root, target, 'develop; echo unsafe'), /commit/i);
});

test('records actual byte hashes and gives mutable branding a revalidating cache policy', async (t) => {
  const release = await collectRelease(await fixture(t), target, sha);
  assert.equal(release.sourceSha, sha);
  assert.equal(release.files.length, 3);
  assert.match(release.files.find((file) => file.key.startsWith('assets/')).cacheControl, /immutable/);
  assert.doesNotMatch(release.files.find((file) => file.key === 'brand/mark.svg').cacheControl, /immutable/);
  assert.equal(release.files.find((file) => file.key === 'index.html').contentType, 'text/html; charset=utf-8');
  assert.match(release.files[0].sha256, /^[a-f0-9]{64}$/);
});

test('publishes self-hosted TrueType fonts with the correct MIME type and revalidating cache before index', async (t) => {
  const root = await fixture(t);
  const fontKey = 'fonts/noto-sans-thai-400.ttf';
  const fontBytes = await readFile(new URL('../apps/web/public/fonts/noto-sans-thai-400.ttf', import.meta.url));
  await mkdir(path.join(root, 'fonts'));
  await writeFile(path.join(root, fontKey), fontBytes);
  const release = await collectRelease(root, target, sha);
  const font = release.files.find((file) => file.key === fontKey);
  assert.equal(font.contentType, 'font/ttf');
  assert.equal(font.bytes, fontBytes.length);
  assert.equal(font.cacheControl, 'no-cache,max-age=0,must-revalidate');

  const aws = awsBoundary({ head: (key) => {
    const file = release.files.find((entry) => entry.key === key);
    return { ContentLength: file.bytes, ContentType: file.contentType, CacheControl: file.cacheControl,
      ChecksumSHA256: Buffer.from(file.sha256, 'hex').toString('base64'), Metadata: { sha256: file.sha256, 'source-sha': sha } };
  } });
  await deployRelease(release, { run: aws.run });
  const fontPut = aws.calls.findIndex((args) => args[1] === 'put-object' && args.includes(fontKey));
  const fontHead = aws.calls.findIndex((args) => args[1] === 'head-object' && args.includes(fontKey));
  const indexPut = aws.calls.findIndex((args) => args[1] === 'put-object' && args.includes('index.html'));
  assert.ok(fontPut >= 0 && fontPut < fontHead && fontHead < indexPut);
  assert.equal(aws.calls[fontPut][aws.calls[fontPut].indexOf('--content-type') + 1], 'font/ttf');
  assert.equal(aws.calls[fontPut][aws.calls[fontPut].indexOf('--cache-control') + 1], 'no-cache,max-age=0,must-revalidate');
  assert.deepEqual(await readFile(aws.calls[fontPut][aws.calls[fontPut].indexOf('--body') + 1]), fontBytes);
});

test('refuses missing entrypoint assets and accidentally bundled secrets or source maps', async (t) => {
  const root = await fixture(t);
  await writeFile(path.join(root, 'index.html'), '<script src="/assets/missing.js"></script>');
  await assert.rejects(collectRelease(root, target, sha), /missing/i);
  await writeFile(path.join(root, 'index.html'), '<script src="/assets/index-AbCd1234.js"></script>');
  await writeFile(path.join(root, '.env'), 'PRIVATE=not-for-publication');
  await assert.rejects(collectRelease(root, target, sha), /unsafe|publish/i);
  await rm(path.join(root, '.env'));
  await writeFile(path.join(root, 'assets/index.js.map'), '{}');
  await assert.rejects(collectRelease(root, target, sha), /unsafe|publish/i);
});

test('refuses a symlink before reading or publishing its target', { skip: process.platform === 'win32' }, async (t) => {
  const root = await fixture(t);
  await symlink(path.join(root, 'index.html'), path.join(root, 'copy.html'));
  await assert.rejects(collectRelease(root, target, sha), /symlink|regular/i);
});

test('denies a mismatched AWS identity before any publication', async (t) => {
  const release = await collectRelease(await fixture(t), target, sha);
  const calls = [];
  await assert.rejects(deployRelease(release, { run: async (args) => {
    calls.push(args);
    return { Account: '000000000000' };
  } }), /account/i);
  assert.equal(calls.length, 1);
});

test('denies a different distribution origin before writing S3 objects', async (t) => {
  const release = await collectRelease(await fixture(t), target, sha);
  const aws = awsBoundary();
  await assert.rejects(deployRelease(release, { run: async (args) => {
    const result = await aws.run(args);
    if (args[1] === 'get-distribution') result.Distribution.DomainName = 'other.cloudfront.net';
    return result;
  } }), /distribution/i);
  assert.equal(aws.calls.some((args) => args[1] === 'put-object'), false);
});

test('publishes and verifies assets before index, never deletes old assets, then waits for invalidation', async (t) => {
  const release = await collectRelease(await fixture(t), target, sha);
  const aws = awsBoundary({ head: (key) => {
    const file = release.files.find((entry) => entry.key === key);
    return { ContentLength: file.bytes, ContentType: file.contentType, CacheControl: file.cacheControl,
      ChecksumSHA256: Buffer.from(file.sha256, 'hex').toString('base64'), Metadata: { sha256: file.sha256, 'source-sha': sha } };
  } });
  await deployRelease(release, { run: aws.run });
  const puts = aws.calls.filter((args) => args[1] === 'put-object');
  assert.equal(puts.at(-1)[puts.at(-1).indexOf('--key') + 1], 'index.html');
  const indexPut = aws.calls.findIndex((args) => args[1] === 'put-object' && args.includes('index.html'));
  const assetHeads = aws.calls.flatMap((args, index) => args[1] === 'head-object' && !args.includes('index.html') ? [index] : []);
  assert.equal(assetHeads.length, 2);
  assert.ok(assetHeads.every((index) => index < indexPut));
  assert.ok(aws.calls.every((args) => !args.some((arg) => /delete|--acl|--profile/.test(arg))));
  assert.equal(aws.calls.at(-1)[1], 'wait');
  assert.ok(aws.calls.some((args) => args[1] === 'create-invalidation' && args.includes('/*')));
  for (const args of puts) assert.equal(args[args.indexOf('--expected-bucket-owner') + 1], target.accountId);
});

test('failed asset verification leaves the existing index untouched', async (t) => {
  const release = await collectRelease(await fixture(t), target, sha);
  const aws = awsBoundary({ failHead: 'assets/index-AbCd1234.js' });
  await assert.rejects(deployRelease(release, { run: aws.run }), /verification failed/i);
  assert.equal(aws.calls.some((args) => args[1] === 'put-object' && args.includes('index.html')), false);
  assert.equal(aws.calls.some((args) => args[1] === 'create-invalidation'), false);
});

test('a stored S3 checksum mismatch prevents index publication even when metadata matches', async (t) => {
  const release = await collectRelease(await fixture(t), target, sha);
  const aws = awsBoundary({ head: (key) => {
    const file = release.files.find((entry) => entry.key === key);
    return { ContentLength: file.bytes, ContentType: file.contentType, CacheControl: file.cacheControl,
      ChecksumSHA256: Buffer.alloc(32).toString('base64'), Metadata: { sha256: file.sha256, 'source-sha': sha } };
  } });
  await assert.rejects(deployRelease(release, { run: aws.run }), /verification failed/i);
  assert.equal(aws.calls.some((args) => args[1] === 'put-object' && args.includes('index.html')), false);
});

test('live verification rejects HTML fallback in place of the published Javascript', async (t) => {
  const release = await collectRelease(await fixture(t), target, sha);
  await assert.rejects(verifyRelease(release, { fetcher: async () => new Response('<html>fallback</html>', { status: 200, headers: { 'content-type': 'text/html' } }) }), /integrity|hash|content/i);
});

test('live verification accepts matching bytes and checks the deep link plus anonymous boundaries', async (t) => {
  const release = await collectRelease(await fixture(t), target, sha);
  const requested = [];
  const result = await verifyRelease(release, { fetcher: async (url) => {
    requested.push(url);
    if (url.includes('.s3.')) return new Response('', { status: 403 });
    const key = new URL(url).pathname.slice(1);
    if (key === 'api/v1/me') return new Response('', { status: 401 });
    const file = release.files.find((entry) => entry.key === (key === 'inventory' ? 'index.html' : key));
    return new Response(await readFile(path.join(release.root, file.key)), { headers: {
      'content-type': file.contentType, 'cache-control': file.cacheControl,
    } });
  } });
  assert.deepEqual(result, { verifiedObjects: 3, deepLink: true, anonymousApiDenied: true, anonymousS3Denied: true });
  assert.equal(requested.length, 6);
});

test('CLI preview never needs AWS; a failed publication persists an explicit uncertainty report', async (t) => {
  const dist = await fixture(t);
  const control = await mkdtemp(path.join(os.tmpdir(), 'stocksense-release-control-'));
  t.after(() => rm(control, { recursive: true, force: true }));
  const targetPath = path.join(control, 'target.json');
  const reportPath = path.join(control, 'report.json');
  await writeFile(targetPath, JSON.stringify(target));
  const script = fileURLToPath(new URL('./deploy-staging-web.mjs', import.meta.url));
  const args = [script, '--dist', dist, '--target', targetPath, '--source-sha', sha, '--report', reportPath];
  const isolatedEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toLowerCase() !== 'path'));
  isolatedEnv.PATH = '';
  await exec(process.execPath, args, { env: isolatedEnv });
  const preview = JSON.parse(await readFile(reportPath, 'utf8'));
  assert.equal(preview.mode, 'preview');
  assert.equal(preview.status, 'planned');
  await assert.rejects(exec(process.execPath, [...args, '--execute'], { env: isolatedEnv }), /ENOENT/);
  const failed = JSON.parse(await readFile(reportPath, 'utf8'));
  assert.equal(failed.status, 'failed');
  assert.equal(failed.publicationMayHaveOccurred, true);
  assert.match(failed.error, /ENOENT/);
});
