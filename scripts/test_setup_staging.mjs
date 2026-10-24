import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  STAGING_APPLICATION_PARAMETER_KEYS,
  STAGING_BOOTSTRAP_PARAMETER_KEYS,
  buildCdkCommands,
  redactSetup,
  renderCostPreview,
  validateSetupInput,
  writeSetupConfig,
} from './setup-staging.mjs';

const valid = {
  profile: 'stocksense-staging',
  region: 'ap-southeast-1',
  accountId: '123456789012',
  cognito: {
    issuer: 'https://cognito-idp.ap-southeast-1.amazonaws.com/ap-southeast-1_example',
    clientId: '0123456789abcdefghijklmnopqrstuv',
    domain: 'https://stocksense-staging.auth.ap-southeast-1.amazoncognito.com',
    requiredScopes: '',
  },
  budgetUsd: 150,
};

test('validates the AWS profile, region and existing Cognito values', () => {
  assert.deepEqual(validateSetupInput(valid), valid);
});

test('normalizes the Cognito discovery URL to its parent issuer', () => {
  const normalized = validateSetupInput({
    ...valid,
    cognito: { ...valid.cognito, issuer: `${valid.cognito.issuer}/.well-known/openid-configuration/` },
  });
  assert.equal(normalized.cognito.issuer, valid.cognito.issuer);
});

test('rejects access-key-shaped input and malformed Cognito values', () => {
  assert.throws(() => validateSetupInput({ ...valid, accessKeyId: 'AKIA123' }), /access key/i);
  assert.throws(() => validateSetupInput({ ...valid, region: 'Singapore' }), /region/i);
  assert.throws(() => validateSetupInput({ ...valid, cognito: { ...valid.cognito, issuer: 'http://localhost/pool' } }), /issuer/i);
  assert.throws(() => validateSetupInput({ ...valid, cognito: { ...valid.cognito, domain: 'https://example.com/path' } }), /domain/i);
  assert.throws(() => validateSetupInput({ ...valid, cognito: { ...valid.cognito, clientId: 'secret' } }), /client/i);
});

test('redacted setup data never contains secret-like fields or values', () => {
  const safe = redactSetup({ ...valid, databasePassword: 'do-not-write', nested: { sessionToken: 'do-not-write' } });
  const serialized = JSON.stringify(safe);
  assert.doesNotMatch(serialized, /do-not-write/);
  assert.doesNotMatch(serialized, /databasePassword|sessionToken/i);
  assert.match(serialized, /stocksense-staging/);
});

test('writes private setup config below the ignored .local directory', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'stocksense-staging-'));
  const file = await writeSetupConfig(valid, path.join(root, '.local', 'staging', 'setup.json'));
  const parsed = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.equal(parsed.profile, valid.profile);
  assert.equal(parsed.cognito.clientId, valid.cognito.clientId);
  assert.doesNotMatch(await fs.readFile(file, 'utf8'), /password|token|secret/i);
});

test('cost preview includes the known baseline and budget without claiming an invoice', () => {
  const preview = renderCostPreview(150);
  assert.match(preview, /116\.26/);
  assert.match(preview, /150/);
  assert.match(preview, /estimate|ประมาณการ/i);
});

test('default command plan contains synth and ordered stack commands but no deploy execution', () => {
  const commands = buildCdkCommands({ cwd: 'D:/repo', outputDir: 'D:/repo/.local/staging/cdk', region: valid.region, profile: valid.profile });
  assert.match(commands.synth, /deployment=staging/);
  assert.match(commands.diff, /-- diff StockSenseStagingFoundation/);
  assert.match(commands.foundation, /StockSenseStagingFoundation/);
  assert.match(commands.bootstrap, /StockSenseStagingBootstrap/);
  assert.match(commands.application, /StockSenseStagingApplication/);
  assert.equal(commands.executeDeploy, false);
  assert.doesNotMatch(commands.previewText, /cdk deploy --all/);
});

test('parameter key contracts stay aligned with the CDK examples', async () => {
  const application = JSON.parse(await fs.readFile('infra/aws/parameters.staging.example.json', 'utf8'));
  const bootstrap = JSON.parse(await fs.readFile('infra/aws/parameters.staging-bootstrap.example.json', 'utf8'));
  assert.deepEqual(application.map((item) => item.ParameterKey), STAGING_APPLICATION_PARAMETER_KEYS);
  assert.deepEqual(bootstrap.map((item) => item.ParameterKey), STAGING_BOOTSTRAP_PARAMETER_KEYS);
});
