import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = JSON.parse(await readFile(join(root, 'infra/aws/staging-backend-target.json'), 'utf8'));
const files = { api: 'bootstrap.zip', worker: 'worker.tar', migration: 'migration.tar' };
function identity(options) {
  const { component, sourceSha, runId, attempt } = options;
  if (!Object.hasOwn(files, component) || !/^[a-f0-9]{40}$/.test(sourceSha ?? '') ||
      !/^[1-9][0-9]{0,19}$/.test(runId ?? '') || !/^[1-9][0-9]{0,3}$/.test(attempt ?? '')) {
    throw new Error('Invalid release identifier: explicit component, full source SHA, run ID and attempt are required.');
  }
  return { component, sourceSha, runId, attempt };
}
async function fingerprint(path) {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink() || info.size < 1 || info.size > 4 * 1024 ** 3) throw new Error('Invalid artifact file.');
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return { bytes: info.size, sha256: hash.digest('hex') };
}
export async function createBundle(directory, options) {
  const release = identity(options);
  const name = files[release.component];
  const bundle = { schemaVersion: 1, ...release, file: { name, ...await fingerprint(join(directory, name)) } };
  await writeFile(join(directory, 'bundle.json'), JSON.stringify(bundle, null, 2) + '\n', { flag: 'wx' });
  return bundle;
}
export async function validateBundle(directory, options) {
  const release = identity(options);
  if (!(await lstat(directory)).isDirectory() || (await lstat(directory)).isSymbolicLink()) throw new Error('Invalid bundle directory.');
  const entries = (await readdir(directory)).sort();
  if (JSON.stringify(entries) !== JSON.stringify(['bundle.json', files[release.component]].sort())) throw new Error('Unexpected bundle files.');
  const manifest = join(directory, 'bundle.json');
  const info = await lstat(manifest);
  if (!info.isFile() || info.isSymbolicLink() || info.size > 16384) throw new Error('Invalid bundle manifest.');
  const bundle = JSON.parse(await readFile(manifest, 'utf8'));
  if (bundle.schemaVersion !== 1 || Object.entries(release).some(([key, value]) => bundle[key] !== value)) throw new Error('Bundle identity mismatch.');
  if (bundle.file?.name !== files[release.component]) throw new Error('Invalid artifact filename.');
  const actual = await fingerprint(join(directory, bundle.file.name));
  if (actual.bytes !== bundle.file.bytes || actual.sha256 !== bundle.file.sha256) throw new Error('Artifact integrity/hash mismatch.');
  return { schemaVersion: 1, ...release, file: { name: bundle.file.name, ...actual } };
}
export function evaluateScan(response) {
  const counts = response?.imageScanFindings?.findingSeverityCounts;
  return response?.imageScanStatus?.status === 'COMPLETE' && counts !== null && typeof counts === 'object' &&
    !Array.isArray(counts) && Object.entries(counts).every(([key, value]) =>
      ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFORMATIONAL', 'UNDEFINED'].includes(key) && Number.isSafeInteger(value) && value >= 0) &&
    (counts.HIGH ?? 0) === 0 && (counts.CRITICAL ?? 0) === 0 && (counts.UNDEFINED ?? 0) === 0;
}
export async function waitForScan(fetch, delay = () => new Promise((resolve) => setTimeout(resolve, 4000)), limit = 30) {
  let response;
  for (let attempt = 0; attempt < limit; attempt++) {
    try { response = await fetch(); }
    catch (error) {
      if (error.awsErrorCode !== 'ScanNotFoundException') throw error;
      response = { imageScanStatus: { status: 'PENDING' } };
    }
    if (!['PENDING', 'IN_PROGRESS'].includes(response.imageScanStatus?.status) || attempt === limit - 1) return response;
    await delay();
  }
  throw new Error('Invalid scan polling limit.');
}
function command(program, args, { input } = {}) {
  try {
    const output = execFileSync(program, args, {
      input, encoding: 'utf8', maxBuffer: 16 * 1024 ** 2, timeout: 240000,
      env: { ...process.env, AWS_PAGER: '', AWS_CLI_AUTO_PROMPT: 'off' }, stdio: ['pipe', 'pipe', 'pipe'],
    });
    if (program === 'aws' && !args.includes('get-login-password')) return JSON.parse(output);
    if (program === 'docker' && args[0] === 'image' && args[1] === 'inspect') return JSON.parse(output);
    return output.trim();
  } catch (error) {
    // Do not surface captured stderr/stdout: credential helpers can contain secrets.
    const failure = new Error(`${program} ${args.slice(0, 2).join(' ')} failed (exit ${error.status ?? 'unknown'}).`);
    if (program === 'aws' && args[0] === 'ecr' && args[1] === 'describe-image-scan-findings' &&
        /\(ScanNotFoundException\)/.test(String(error.stderr ?? ''))) failure.awsErrorCode = 'ScanNotFoundException';
    throw failure;
  }
}
export async function publishBundle(directory, options, run = command) {
  const bundle = await validateBundle(directory, options);
  const aws = (service, operation, ...args) => run('aws', [service, operation, ...args, '--region', target.region, '--output', 'json', '--no-cli-pager']);
  const caller = await aws('sts', 'get-caller-identity');
  if (caller.Account !== target.account) throw new Error('AWS account mismatch; no artifacts published.');
  const prefix = `staging-releases/${bundle.sourceSha}/${bundle.runId}-${bundle.attempt}/${bundle.component}`;
  async function putFile(path, key, contentType) {
    const file = await fingerprint(path);
    const checksum = Buffer.from(file.sha256, 'hex').toString('base64');
    const put = await aws('s3api', 'put-object', '--bucket', target.artifactsBucket, '--key', key,
      '--body', path, '--content-type', contentType, '--checksum-algorithm', 'SHA256', '--checksum-sha256', checksum,
      '--server-side-encryption', 'AES256', '--if-none-match', '*');
    if (typeof put.VersionId !== 'string' || !put.VersionId || put.VersionId === 'null') throw new Error('S3 immutable object version is required.');
    const head = await aws('s3api', 'head-object', '--bucket', target.artifactsBucket, '--key', key,
      '--version-id', put.VersionId, '--checksum-mode', 'ENABLED');
    if (head.VersionId !== put.VersionId || head.ContentLength !== file.bytes || head.ChecksumSHA256 !== checksum) throw new Error('S3 checksum/integrity verification failed.');
    return { bucket: target.artifactsBucket, key, versionId: put.VersionId, ...file };
  }
  const result = { schemaVersion: 1, ...bundle, account: target.account, region: target.region, deployed: false, status: 'PREPARED' };
  if (bundle.component === 'api') {
    result.artifact = await putFile(join(directory, bundle.file.name), `${prefix}/bootstrap.zip`, 'application/zip');
  } else {
    const repository = target[`${bundle.component}Repository`];
    const repositories = await aws('ecr', 'describe-repositories', '--repository-names', repository);
    const configuration = repositories.repositories?.[0];
    if (configuration?.imageTagMutability !== 'IMMUTABLE' || configuration.imageScanningConfiguration?.scanOnPush !== true) throw new Error('ECR must have immutable tags and scan-on-push enabled.');
    const localImage = `stocksense-release-${bundle.component}:${bundle.sourceSha}`;
    await run('docker', ['load', '--input', join(directory, bundle.file.name)]);
    const inspected = await run('docker', ['image', 'inspect', localImage]);
    if (inspected.length !== 1 || inspected[0].Os !== 'linux' || inspected[0].Architecture !== 'amd64') throw new Error('Expected exactly one Linux amd64 image.');
    const registry = `${target.account}.dkr.ecr.${target.region}.amazonaws.com`;
    const tag = `gh-${bundle.sourceSha}-${bundle.runId}-${bundle.attempt}`;
    const destination = `${registry}/${repository}:${tag}`;
    const password = await run('aws', ['ecr', 'get-login-password', '--region', target.region]);
    await run('docker', ['login', '--username', 'AWS', '--password-stdin', registry], { input: password });
    await run('docker', ['tag', localImage, destination]);
    await run('docker', ['push', destination]);
    const images = await aws('ecr', 'describe-images', '--repository-name', repository, '--image-ids', `imageTag=${tag}`);
    const digest = images.imageDetails?.[0]?.imageDigest;
    if (!/^sha256:[a-f0-9]{64}$/.test(digest ?? '')) throw new Error('ECR did not return an immutable digest.');
    result.artifact = { repository, tag, digest, uri: `${registry}/${repository}@${digest}`, localImageId: inspected[0].Id };
    const scan = await waitForScan(() => aws('ecr', 'describe-image-scan-findings', '--repository-name', repository, '--image-id', `imageDigest=${digest}`));
    result.scan = { status: scan.imageScanStatus?.status, completedAt: scan.imageScanFindings?.imageScanCompletedAt,
      counts: scan.imageScanFindings?.findingSeverityCounts };
    if (!evaluateScan(scan)) result.status = 'REJECTED';
  }
  const reportFile = resolve(options.reportFile ?? join(directory, 'result.json'));
  await writeFile(reportFile, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  await putFile(reportFile, `${prefix}/release.json`, 'application/json');
  if (result.status !== 'PREPARED') throw new Error('Image scan rejected; result recorded; no runtime deployment performed.');
  return result;
}

async function main() {
  const args = process.argv.slice(2);
  const flags = new Map();
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (!['--create', '--execute', '--directory', '--component', '--source-sha', '--run-id', '--attempt', '--report'].includes(flag) || flags.has(flag)) throw new Error('Unknown or duplicate argument.');
    flags.set(flag, ['--create', '--execute'].includes(flag) ? true : args[++i]);
  }
  if (flags.get('--create') && flags.get('--execute')) throw new Error('Create and execute are separate operations.');
  const directory = resolve(flags.get('--directory') ?? '.local/staging-backend-bundle');
  const options = { component: flags.get('--component'), sourceSha: flags.get('--source-sha'), runId: flags.get('--run-id'),
    attempt: flags.get('--attempt'), reportFile: flags.get('--report') };
  const result = flags.get('--create') ? await createBundle(directory, options) : flags.get('--execute') ?
    await publishBundle(directory, options) : await validateBundle(directory, options);
  console.log(JSON.stringify(result, null, 2));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
