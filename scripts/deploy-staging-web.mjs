import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { readdir, readFile, writeFile, mkdtemp, unlink, rmdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json',
};

export function validateTarget(target) {
  if (!/^\d{12}$/.test(target.accountId ?? '')) throw new Error('Invalid AWS account');
  if (!/^[a-z]{2}-[a-z]+-\d$/.test(target.region ?? '')) throw new Error('Invalid AWS region');
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(target.bucket ?? '')) throw new Error('Invalid frontend bucket');
  if (!/^[A-Z0-9]{8,32}$/.test(target.distributionId ?? '')) throw new Error('Invalid CloudFront distribution');
  if (!/^https:\/\/[a-z0-9]+\.cloudfront\.net$/.test(target.origin ?? '')) throw new Error('Invalid staging origin');
  return target;
}

export async function collectRelease(dist, target, sourceSha) {
  validateTarget(target);
  if (!/^[a-f0-9]{40}$/.test(sourceSha ?? '')) throw new Error('A full lowercase commit SHA is required');
  const root = path.resolve(dist);
  const files = [];
  async function walk(directory, prefix = '') {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const key = `${prefix}${entry.name}`;
      if (entry.isSymbolicLink()) throw new Error(`Refusing symlink: ${key}`);
      if (!/^[A-Za-z0-9_/-][A-Za-z0-9_./-]*$/.test(key) || entry.name.startsWith('.') || /^(api|auth|\.releases)(\/|$)/.test(key)) {
        throw new Error(`Unsafe publication path: ${key}`);
      }
      if (entry.isDirectory()) { await walk(path.join(directory, entry.name), `${key}/`); continue; }
      const contentType = types[path.extname(key).toLowerCase()];
      if (!entry.isFile() || !contentType || (key.endsWith('.html') && key !== 'index.html')) throw new Error(`Unsafe file for publication: ${key}`);
      const bytes = await readFile(path.join(root, key));
      const immutable = /^assets\/.+-[A-Za-z0-9_-]{8,}\.[A-Za-z0-9]+$/.test(key);
      files.push({ key, bytes: bytes.length, sha256: hash(bytes), contentType,
        cacheControl: immutable ? 'public,max-age=31536000,immutable' : 'no-cache,max-age=0,must-revalidate' });
    }
  }
  await walk(root);
  if (!files.some((file) => file.key === 'index.html') || !files.some((file) => file.key.endsWith('.js'))) throw new Error('Missing built index.html or Javascript assets');
  const html = await readFile(path.join(root, 'index.html'), 'utf8');
  for (const match of html.matchAll(/(?:src|href)=["']([^"']+)["']/g)) {
    if (/^(https?:|data:|#)/.test(match[1])) continue;
    const key = match[1].replace(/^\//, '').split(/[?#]/)[0];
    if (key && !files.some((file) => file.key === key)) throw new Error(`Missing entrypoint asset: ${key}`);
  }
  files.sort((a, b) => a.key.localeCompare(b.key));
  return { root, target: { ...target }, sourceSha, files };
}

function awsRunner(region) {
  return async (args) => {
    const { stdout } = await execute('aws', [...args, '--region', region, '--no-cli-pager', '--output', 'json'], {
      encoding: 'utf8', maxBuffer: 1024 * 1024,
      timeout: args[1] === 'wait' ? 600_000 : 60_000,
    });
    return stdout.trim() ? JSON.parse(stdout) : {};
  };
}

export async function deployRelease(release, { run = awsRunner(release.target.region) } = {}) {
  const { target, sourceSha } = release;
  const current = await collectRelease(release.root, target, sourceSha);
  if (JSON.stringify(current.files) !== JSON.stringify(release.files)) throw new Error('Release files changed after review');
  const identity = await run(['sts', 'get-caller-identity']);
  if (identity.Account !== target.accountId) throw new Error('AWS account does not match the staging target');
  const { Distribution: distribution } = await run(['cloudfront', 'get-distribution', '--id', target.distributionId]);
  const expectedOrigin = `${target.bucket}.s3.${target.region}.amazonaws.com`;
  if (distribution?.ARN !== `arn:aws:cloudfront::${target.accountId}:distribution/${target.distributionId}` ||
      distribution.DomainName !== new URL(target.origin).hostname || !distribution.DistributionConfig?.Enabled ||
      !distribution.DistributionConfig.Origins?.Items?.some((origin) => origin.DomainName === expectedOrigin)) {
    throw new Error('CloudFront distribution does not match the reviewed staging origin/bucket');
  }
  async function upload(file, body = path.join(release.root, file.key)) {
    await run(['s3api', 'put-object', '--bucket', target.bucket, '--key', file.key, '--body', body,
      '--content-type', file.contentType, '--cache-control', file.cacheControl,
      '--metadata', `sha256=${file.sha256},source-sha=${sourceSha}`,
      '--checksum-algorithm', 'SHA256', '--expected-bucket-owner', target.accountId]);
  }
  async function verifyObject(file) {
    const result = await run(['s3api', 'head-object', '--bucket', target.bucket, '--key', file.key,
      '--checksum-mode', 'ENABLED', '--expected-bucket-owner', target.accountId]);
    if (result.ContentLength !== file.bytes || result.ContentType !== file.contentType ||
        result.CacheControl !== file.cacheControl || result.ChecksumSHA256 !== Buffer.from(file.sha256, 'hex').toString('base64') ||
        result.Metadata?.sha256 !== file.sha256 || result.Metadata?.['source-sha'] !== sourceSha) {
      throw new Error(`S3 object verification failed: ${file.key}`);
    }
  }
  for (const file of release.files.filter((file) => file.key !== 'index.html')) {
    await upload(file);
    await verifyObject(file);
  }
  const manifestDirectory = await mkdtemp(path.join(os.tmpdir(), 'stocksense-publish-'));
  const manifestPath = path.join(manifestDirectory, 'release.json');
  try {
    const manifest = Buffer.from(JSON.stringify({ sourceSha, publishedAt: new Date().toISOString(), target, files: release.files }, null, 2));
    await writeFile(manifestPath, manifest);
    await upload({ key: `.releases/${sourceSha}.json`, contentType: 'application/json', cacheControl: 'no-store', sha256: hash(manifest) }, manifestPath);
  } finally {
    await unlink(manifestPath).catch(() => undefined);
    await rmdir(manifestDirectory);
  }
  const index = release.files.find((file) => file.key === 'index.html');
  await upload(index);
  await verifyObject(index);
  const { Invalidation: invalidation } = await run(['cloudfront', 'create-invalidation', '--distribution-id', target.distributionId, '--paths', '/*']);
  if (!invalidation?.Id) throw new Error('CloudFront did not return an invalidation ID');
  await run(['cloudfront', 'wait', 'invalidation-completed', '--distribution-id', target.distributionId, '--id', invalidation.Id]);
  return { sourceSha, invalidationId: invalidation.Id, origin: target.origin };
}

export async function verifyRelease(release, { fetcher = fetch } = {}) {
  const get = (url, options = {}) => fetcher(url, { signal: AbortSignal.timeout(30_000), ...options });
  for (const file of release.files) {
    const response = await get(`${release.target.origin}/${file.key}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (response.status !== 200 || hash(bytes) !== file.sha256 ||
        !(response.headers.get('content-type') ?? '').startsWith(file.contentType.split(';')[0]) ||
        response.headers.get('cache-control') !== file.cacheControl) throw new Error(`Live content integrity failed: ${file.key}`);
  }
  const deep = await get(`${release.target.origin}/inventory`);
  if (deep.status !== 200 || hash(Buffer.from(await deep.arrayBuffer())) !== release.files.find((file) => file.key === 'index.html').sha256) throw new Error('SPA deep link failed');
  const denied = await get(`${release.target.origin}/api/v1/me`, { redirect: 'manual' });
  if (denied.status !== 401) throw new Error('Anonymous API denial failed');
  const s3 = await get(`https://${release.target.bucket}.s3.${release.target.region}.amazonaws.com/index.html`);
  if (s3.status !== 403) throw new Error('S3 anonymous boundary failed');
  return { verifiedObjects: release.files.length, deepLink: true, anonymousApiDenied: true, anonymousS3Denied: true };
}

async function main() {
  const args = process.argv.slice(2);
  const flags = new Set(['--execute', '--verify-only']);
  const values = new Set(['--dist', '--source-sha', '--target', '--report']);
  const options = {};
  for (let index = 0; index < args.length; index++) {
    const flag = args[index];
    if (flags.has(flag)) options[flag] = true;
    else if (values.has(flag) && args[index + 1] && !args[index + 1].startsWith('--')) options[flag] = args[++index];
    else throw new Error(`Unknown or incomplete argument: ${flag}`);
  }
  if (options['--execute'] && options['--verify-only']) throw new Error('Choose execute or verify-only');
  const defaultTarget = fileURLToPath(new URL('../infra/aws/staging-web-target.json', import.meta.url));
  const target = JSON.parse(await readFile(options['--target'] ?? defaultTarget, 'utf8'));
  const release = await collectRelease(options['--dist'] ?? 'apps/web/dist', target, options['--source-sha']);
  const report = { sourceSha: release.sourceSha, target, files: release.files,
    mode: options['--execute'] ? 'publish' : options['--verify-only'] ? 'verify-only' : 'preview', status: 'planned' };
  try {
    if (options['--execute']) {
      report.status = 'publication-started';
      report.deployment = await deployRelease(release);
    }
    if (options['--execute'] || options['--verify-only']) report.verification = await verifyRelease(release);
    report.status = options['--execute'] || options['--verify-only'] ? 'verified' : 'planned';
  } catch (error) {
    report.status = 'failed';
    report.error = error.message;
    report.publicationMayHaveOccurred = Boolean(options['--execute']);
    throw error;
  } finally {
    if (options['--report']) await writeFile(options['--report'], `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify(report, null, 2));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
