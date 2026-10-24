#!/usr/bin/env node

import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const STAGING_APPLICATION_PARAMETER_KEYS = [
  'ExistingCognitoIssuer',
  'ExistingUserPoolClientId',
  'ExistingCognitoDomain',
  'CognitoRequiredScopes',
  'DatabaseUrlSecretArn',
  'ApiArtifactKey',
  'ApiArtifactVersion',
  'WorkerImageDigest',
];

export const STAGING_BOOTSTRAP_PARAMETER_KEYS = [
  'MigrationDatabaseUrlSecretArn',
  'MigrationImageDigest',
];

const DEFAULT_OUTPUT_DIR = path.join('.local', 'staging');
const BASELINE_USD = 116.26;
const LIGHT_USE_LOW_USD = 120;
const LIGHT_USE_HIGH_USD = 140;

const SECRET_FIELD = /(secret|password|token|credential|access.?key|private.?key|cookie|session)/i;
const PROFILE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9+=,.@_-]{0,127}$/;
const REGION_PATTERN = /^[a-z]{2}(?:-[a-z0-9]+)+-\d+$/;
const CLIENT_ID_PATTERN = /^[A-Za-z0-9_-]{20,128}$/;
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

function fail(message) {
  throw new Error(message);
}

function nonEmpty(value, label) {
  if (typeof value !== 'string' || value.trim() === '') fail(`${label} is required.`);
  return value.trim();
}

function httpsUrl(value, label, { onePathSegment = false, noPath = false } = {}) {
  const raw = nonEmpty(value, label);
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    fail(`${label} must be a valid HTTPS URL.`);
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.hash || parsed.search) {
    fail(`${label} must be an HTTPS URL without credentials, query, or fragment.`);
  }
  if (raw.endsWith('/')) fail(`${label} must not have a trailing slash.`);
  if (noPath && parsed.pathname !== '/') fail(`${label} must not include a path.`);
  if (onePathSegment && !/^\/[^/]+$/.test(parsed.pathname)) fail(`${label} must contain exactly one pool path segment.`);
  return parsed.toString().replace(/\/$/, '');
}

function validateCognitoIssuer(value) {
  const supplied = nonEmpty(value, 'Cognito issuer')
    // AWS documentation and browser tools often expose the discovery URL. The
    // stack needs its parent issuer, so accept and normalize that safe suffix.
    .replace(/\/\.well-known\/openid-configuration\/?$/, '')
    .replace(/\/+$/, '');
  const issuer = httpsUrl(supplied, 'Cognito issuer', { onePathSegment: true });
  const parsed = new URL(issuer);
  if (!parsed.hostname.includes('cognito-idp.') && !parsed.hostname.endsWith('.amazoncognito.com')) {
    fail('Cognito issuer must use the AWS Cognito issuer host or an approved Cognito custom issuer, for example https://cognito-idp.<region>.amazonaws.com/<user-pool-id>.');
  }
  return issuer;
}

function validateCognitoDomain(value) {
  const domain = httpsUrl(value, 'Cognito domain', { noPath: true });
  const parsed = new URL(domain);
  if (!parsed.hostname.endsWith('.amazoncognito.com') && !parsed.hostname.includes('.')) {
    fail('Cognito domain must be the managed login domain or an approved HTTPS custom domain.');
  }
  return domain;
}

function validateScopes(value) {
  const scopes = typeof value === 'string' ? value.trim() : '';
  if (scopes === '') return '';
  if (!scopes.split(/\s+/).every((scope) => /^[A-Za-z0-9:_\/-]+$/.test(scope))) {
    fail('Cognito scopes must be space-separated OAuth scope names.');
  }
  return scopes;
}

function validateDigest(value, label) {
  const digest = nonEmpty(value, label);
  if (!DIGEST_PATTERN.test(digest)) fail(`${label} must be a full lowercase sha256 digest.`);
  return digest;
}

/** Validate only values that are safe for the local setup selection file. */
export function validateSetupInput(inputValue) {
  if (!inputValue || typeof inputValue !== 'object') fail('Staging setup input must be an object.');
  for (const key of Object.keys(inputValue)) {
    if (SECRET_FIELD.test(key) && !['profile'].includes(key)) fail(`Refusing secret-like input field: ${key} (access key/secret). Use AWS SSO or temporary credentials; never paste keys here.`);
  }
  const profile = nonEmpty(inputValue.profile, 'AWS profile');
  if (!PROFILE_PATTERN.test(profile)) fail('AWS profile contains unsupported characters.');
  const region = nonEmpty(inputValue.region, 'AWS region');
  if (!REGION_PATTERN.test(region)) fail('AWS region must look like ap-southeast-1 or us-gov-west-1.');
  const accountId = inputValue.accountId === undefined || inputValue.accountId === '' ? undefined : nonEmpty(inputValue.accountId, 'AWS account ID');
  if (accountId !== undefined && !/^\d{12}$/.test(accountId)) fail('AWS account ID must contain 12 digits.');
  const cognito = inputValue.cognito;
  if (!cognito || typeof cognito !== 'object') fail('Existing Cognito issuer, client ID, and domain are required.');
  const issuer = validateCognitoIssuer(cognito.issuer);
  const clientId = nonEmpty(cognito.clientId, 'Cognito client ID');
  if (!CLIENT_ID_PATTERN.test(clientId)) fail('Cognito client ID format is invalid. Use the existing public app client ID, not a secret.');
  const domain = validateCognitoDomain(cognito.domain);
  const requiredScopes = validateScopes(cognito.requiredScopes);
  const budgetUsd = Number(inputValue.budgetUsd ?? 150);
  if (!Number.isFinite(budgetUsd) || budgetUsd <= 0 || budgetUsd > 1_000_000) fail('Monthly budget must be a positive amount.');
  return {
    profile,
    region,
    ...(accountId ? { accountId } : {}),
    cognito: { issuer, clientId, domain, requiredScopes },
    budgetUsd: Math.round(budgetUsd * 100) / 100,
  };
}

function redactValue(value, key = '') {
  if (SECRET_FIELD.test(key)) return undefined;
  if (Array.isArray(value)) return value.map((item) => redactValue(item)).filter((item) => item !== undefined);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value)
      .filter(([childKey]) => !SECRET_FIELD.test(childKey))
      .map(([childKey, childValue]) => [childKey, redactValue(childValue, childKey)])
      .filter(([, childValue]) => childValue !== undefined));
  }
  return value;
}

export function redactSetup(value) {
  return redactValue(value);
}

export async function writeSetupConfig(config, filePath = path.join(DEFAULT_OUTPUT_DIR, 'setup.json')) {
  const safeConfig = redactSetup(validateSetupInput(config));
  const absolute = path.resolve(filePath);
  await fs.mkdir(path.dirname(absolute), { recursive: true, mode: 0o700 });
  await fs.writeFile(absolute, `${JSON.stringify({ ...safeConfig, savedAt: new Date().toISOString() }, null, 2)}\n`, { mode: 0o600 });
  return absolute;
}

export function renderCostPreview(budgetUsd = 150) {
  return [
    'Cost preview (estimate, not an invoice; no AWS resource is created by this wizard):',
    `  baseline profile: about $${BASELINE_USD.toFixed(2)}/month`,
    `  light-use planning range: about $${LIGHT_USE_LOW_USD}–$${LIGHT_USE_HIGH_USD}/month`,
    `  suggested AWS Budget alert: $${Number(budgetUsd).toFixed(2)}/month`,
    '  largest assumptions: one NAT gateway, one db.t4g.micro RDS instance, and one 1 vCPU/2 GiB worker.',
    '  traffic, logs, retained versions, data transfer, tax, and free-tier eligibility can change the bill.',
  ].join('\n');
}

function quote(value) {
  return JSON.stringify(String(value));
}

export function buildCdkCommands({ cwd = process.cwd(), outputDir = path.join(DEFAULT_OUTPUT_DIR, 'cdk'), profile, region }) {
  const context = `-c deployment=staging --profile ${quote(profile)} --region ${quote(region)}`;
  const synth = `npm run synth --workspace @stocksense/infra -- --quiet --output ${quote(outputDir)} ${context}`;
  const app = `npm run cdk --workspace @stocksense/infra --`;
  const diff = `${app} diff StockSenseStagingFoundation ${context}`;
  const foundation = `${app} deploy StockSenseStagingFoundation ${context}`;
  const bootstrap = `${app} deploy StockSenseStagingBootstrap ${context} --parameters <private-bootstrap-parameters>`;
  const application = `${app} deploy StockSenseStagingApplication ${context} --parameters <private-application-parameters>`;
  return {
    cwd,
    synth,
    diff,
    foundation,
    bootstrap,
    application,
    executeDeploy: false,
    previewText: [
      'Ordered commands (review and run separately after the required gates):',
      `1. ${foundation}`,
      '   Stop and record Foundation outputs before continuing.',
      `2. ${bootstrap}`,
      '   Run the migration task explicitly and verify the restricted role.',
      `3. ${application}`,
      '   Deploy only after artifacts, secrets, Cognito callback URLs, and smoke-test identities are ready.',
    ].join('\n'),
  };
}

function parseArgs(argv) {
  const args = { outputDir: DEFAULT_OUTPUT_DIR, synth: true, validateCognito: false, deploy: false, yes: false, diff: false, nonInteractive: false };
  const takesValue = new Set(['profile', 'region', 'account-id', 'issuer', 'client-id', 'domain', 'scopes', 'budget-usd', 'output-dir', 'confirm-deploy']);
  if (['access-key-id', 'secret-access-key', 'session-token'].some((blocked) => argv.includes(`--${blocked}`))) {
    fail('Access-key input is intentionally unsupported. Configure AWS IAM Identity Center/SSO and use a temporary profile.');
  }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--help' || token === '-h') args.help = true;
    else if (token === '--no-synth') args.synth = false;
    else if (token === '--non-interactive') args.nonInteractive = true;
    else if (token === '--validate-cognito') args.validateCognito = true;
    else if (token === '--diff') args.diff = true;
    else if (token === '--deploy') args.deploy = true;
    else if (token === '--yes') args.yes = true;
    else if (token.startsWith('--')) {
      const key = token.slice(2);
      if (!takesValue.has(key)) fail(`Unknown option ${token}.`);
      const value = argv[++index];
      if (!value || value.startsWith('--')) fail(`${token} requires a value.`);
      const normalized = key.replaceAll('-', '_');
      args[normalized === 'output_dir' ? 'outputDir' : normalized] = value;
    } else fail(`Unexpected argument ${token}.`);
  }
  return args;
}

async function promptMissing(args, io) {
  if (args.nonInteractive) return args;
  const rl = readline.createInterface({ input: io.input, output: io.output });
  try {
    const ask = async (label, current = '') => {
      const answer = await rl.question(`${label}${current ? ` [${current}]` : ''}: `);
      return answer.trim() || current;
    };
    args.profile ??= await ask('AWS SSO profile', process.env.AWS_PROFILE || '');
    args.region ??= await ask('AWS region', process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'ap-southeast-1');
    args.account_id ??= await ask('AWS account ID (optional; 12 digits)', '');
    args.issuer ??= await ask('Existing Cognito issuer URL', '');
    args.client_id ??= await ask('Existing public Cognito app client ID', '');
    args.domain ??= await ask('Existing Cognito managed-login domain', '');
    args.scopes ??= await ask('Required access-token scopes (optional, space separated)', '');
    args.budget_usd ??= await ask('Monthly budget alert in USD', '150');
    return args;
  } finally {
    rl.close();
  }
}

async function validateCognitoEndpoints(config, fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') fail('This Node runtime does not provide fetch; rerun with Node 18+ or skip network validation.');
  const discoveryUrl = `${config.cognito.issuer}/.well-known/openid-configuration`;
  const discoveryResponse = await fetchImpl(discoveryUrl, { headers: { accept: 'application/json' } });
  if (!discoveryResponse.ok) fail(`Cognito OIDC discovery failed with HTTP ${discoveryResponse.status}.`);
  const discovery = await discoveryResponse.json();
  if (discovery.issuer !== config.cognito.issuer) fail('Cognito discovery issuer does not match the configured issuer.');
  if (typeof discovery.jwks_uri !== 'string' || !discovery.jwks_uri.startsWith('https://')) fail('Cognito discovery did not return a secure JWKS URI.');
  const jwksResponse = await fetchImpl(discovery.jwks_uri, { headers: { accept: 'application/json' } });
  if (!jwksResponse.ok) fail(`Cognito JWKS validation failed with HTTP ${jwksResponse.status}.`);
  const jwks = await jwksResponse.json();
  if (!Array.isArray(jwks.keys) || jwks.keys.length === 0) fail('Cognito JWKS did not contain signing keys.');
  return { discovery: true, jwks: true };
}

function run(command, args, cwd, io) {
  // Windows npm.cmd is a shell shim and Node 24 can reject it with EINVAL when
  // shell:false. Invoke npm's JS entrypoint through the current Node binary so
  // user-supplied paths never need shell interpolation.
  const npmCli = process.env.npm_execpath || path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  const executable = process.platform === 'win32' && command === 'npm' ? process.execPath : command;
  const commandArgs = process.platform === 'win32' && command === 'npm' ? [npmCli, ...args] : args;
  const result = spawnSync(executable, commandArgs, { cwd, stdio: 'inherit', shell: false });
  if (result.error) throw result.error;
  if (result.status !== 0) fail(`${command} exited with status ${result.status}.`);
}

function printHelp(io) {
  io.output.write([
    'StockSense staging setup (safe by default)',
    '',
    'Collects non-secret AWS SSO/profile, region and existing Cognito values, writes .local/staging/setup.json,',
    'shows the cost/resource plan, and optionally runs a local CDK synth. It never accepts long-lived access keys.',
    '',
    'Examples:',
    '  npm run staging:setup',
    '  npm run staging:setup -- --non-interactive --profile stocksense-staging --region ap-southeast-1 \\',
    '    --issuer https://cognito-idp.ap-southeast-1.amazonaws.com/<pool-id> \\',
    '    --client-id <public-client-id> --domain https://<domain>.auth.ap-southeast-1.amazoncognito.com',
    '',
    'Network validation is opt-in: add --validate-cognito. A deploy is never run unless a separate',
    'interactive confirmation is completed; this wizard does not create AWS resources on its own.',
    '',
  ].join('\n'));
}

export async function main(argv = process.argv.slice(2), io = { input, output }) {
  let args = parseArgs(argv);
  if (args.help) {
    printHelp(io);
    return { status: 'help' };
  }
  args = await promptMissing(args, io);
  const config = validateSetupInput({
    profile: args.profile,
    region: args.region,
    accountId: args.account_id,
    cognito: { issuer: args.issuer, clientId: args.client_id, domain: args.domain, requiredScopes: args.scopes },
    budgetUsd: args.budget_usd,
  });
  const file = await writeSetupConfig(config, path.join(args.outputDir, 'setup.json'));
  io.output.write(`Saved non-secret setup selection to ${file}\n`);
  io.output.write(`AWS credentials: use IAM Identity Center/SSO profile '${config.profile}' (no access keys are stored).\n`);
  io.output.write(renderCostPreview(config.budgetUsd) + '\n');
  io.output.write('Resources in this staging profile: VPC/NAT, private RDS PostgreSQL, S3 + CloudFront, ECR, ECS/Fargate worker, Go Lambda/API Gateway, Cognito JWT authorizer, Secrets Manager, CloudWatch, and Cloud Map.\n');

  if (args.validateCognito) {
    await validateCognitoEndpoints(config);
    io.output.write('Cognito OIDC discovery and JWKS validation passed (no token or secret was printed).\n');
  }

  const commands = buildCdkCommands({ cwd: process.cwd(), outputDir: path.join(args.outputDir, 'cdk'), profile: config.profile, region: config.region });
  if (args.synth) {
    io.output.write(`Running local synth: ${commands.synth}\n`);
    run('npm', ['run', 'synth', '--workspace', '@stocksense/infra', '--', '--quiet', '--output', path.resolve(args.outputDir, 'cdk'), '-c', 'deployment=staging', '--profile', config.profile, '--region', config.region], process.cwd(), io);
  } else {
    io.output.write('Local synth skipped (--no-synth).\n');
  }
  io.output.write(commands.previewText + '\n');
  io.output.write('Sources for each value are documented in docs/deployment/staging-setup.md.\n');

  if (args.diff) {
    io.output.write(`Running read-only CDK diff for Foundation: ${commands.diff}\n`);
    run('npm', ['run', 'cdk', '--workspace', '@stocksense/infra', '--', 'diff', 'StockSenseStagingFoundation', '-c', 'deployment=staging', '--profile', config.profile, '--region', config.region], process.cwd(), io);
  }
  if (args.deploy) {
    if (args.confirm_deploy !== 'DEPLOY STAGING' || !args.yes) {
      fail('Deployment requires --deploy --yes --confirm-deploy "DEPLOY STAGING" after an account-specific cost and identity review.');
    }
    fail('Deployment execution is disabled in this preparation wizard. Run the reviewed, ordered CDK commands manually after explicit paid-action approval.');
  }
  return { status: 'ready', config, file, commands };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch((error) => {
    console.error(`Setup stopped: ${error.message}`);
    process.exitCode = 1;
  });
}
