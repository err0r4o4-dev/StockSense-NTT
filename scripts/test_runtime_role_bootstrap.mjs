import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { setTimeout } from 'node:timers/promises';
import { test } from 'node:test';

// Opt-in, disposable PostgreSQL 16 only. No inherited database URLs, ports,
// volumes or network; credentials remain in process environment/stdin.
test('runtime bootstrap works as a non-superuser and rejects unsafe existing roles', {
  skip: process.env.STOCKSENSE_BOOTSTRAP_DOCKER_TEST !== '1', timeout: 90000,
}, async () => {
  const root = resolve(import.meta.dirname, '..');
  const name = `stocksense-bootstrap-test-${randomUUID()}`;
  const password = randomBytes(32).toString('hex');
  const runtimePassword = randomBytes(32).toString('hex');
  const env = { ...process.env, POSTGRES_PASSWORD: password, PGPASSWORD: password,
    POSTGRES_RUNTIME_PASSWORD: runtimePassword };
  const docker = (args, input) => spawnSync('docker', args, {
    env, input, encoding: 'utf8', windowsHide: true, timeout: 30000,
  });
  const redact = (value = '') => value.replaceAll(password, '[redacted]').replaceAll(runtimePassword, '[redacted]');
  const ok = (result) => {
    assert.equal(result.status, 0, redact(`${result.error?.message ?? ''}\n${result.stdout}\n${result.stderr}`));
    return result.stdout.trim();
  };
  const sql = (statement, user = 'postgres', database = 'postgres') => docker([
    'exec', '-i', '-e', 'PGPASSWORD', '-e', 'POSTGRES_RUNTIME_PASSWORD', name,
    'psql', '-X', '-qAt', '--no-password', '-h', '127.0.0.1', '-U', user, '-d', database,
    '-v', 'ON_ERROR_STOP=1',
  ], statement);
  let started = false;
  try {
    ok(docker(['run', '-d', '--rm', '--pull=never', '--network', 'none', '--name', name,
      '--label', 'stocksense.verification.owner=bootstrap-regression',
      '--tmpfs', '/var/lib/postgresql/data', '-e', 'POSTGRES_PASSWORD', 'postgres:16-alpine']));
    started = true;
    let ready = false;
    for (let attempt = 0; attempt < 80; attempt++) {
      if (sql('SELECT 1').status === 0) { ready = true; break; }
      await setTimeout(250);
    }
    assert.equal(ready, true, 'owned PostgreSQL did not become ready');
    ok(sql(`CREATE ROLE bootstrap_owner LOGIN CREATEROLE CREATEDB PASSWORD '${password}';
      CREATE DATABASE bootstrap_test OWNER bootstrap_owner;`));
    assert.equal(ok(sql('SELECT rolsuper FROM pg_roles WHERE rolname=current_user',
      'bootstrap_owner', 'bootstrap_test')), 'f');
    for (const source of readdirSync(resolve(root, 'services/api/migrations')).filter((file) => file.endsWith('.up.sql')).sort()) {
      ok(sql(`BEGIN;\n${readFileSync(resolve(root, 'services/api/migrations', source), 'utf8')}\nCOMMIT;`, 'bootstrap_owner', 'bootstrap_test'));
    }
    const script = readFileSync(resolve(root, 'infra/local/runtime-role.sql'), 'utf8');
    ok(sql(script, 'bootstrap_owner', 'bootstrap_test'));
    ok(sql(script, 'bootstrap_owner', 'bootstrap_test'));
    assert.equal(ok(sql("SELECT NOT (rolsuper OR rolbypassrls OR rolreplication OR rolcreaterole OR rolcreatedb OR rolinherit) FROM pg_roles WHERE rolname='stocksense_runtime'")), 't');
    for (const flag of ['SUPERUSER', 'BYPASSRLS', 'REPLICATION']) {
      ok(sql(`ALTER ROLE stocksense_runtime ${flag}`));
      const denied = sql(script, 'bootstrap_owner', 'bootstrap_test');
      assert.notEqual(denied.status, 0, `bootstrap must reject ${flag}`);
      assert.match(redact(denied.stderr), /unsafe existing stocksense_runtime role/);
      ok(sql(`ALTER ROLE stocksense_runtime NO${flag}`));
    }
  } finally {
    if (started) ok(docker(['rm', '-f', name]));
  }
});
