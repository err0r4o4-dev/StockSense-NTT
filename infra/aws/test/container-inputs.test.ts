import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const loadModule = createRequire(__filename);
const { load } = loadModule('js-yaml') as { load: (source: string) => unknown };
const root = resolve(__dirname, '../../..');
const compose = load(readFileSync(resolve(root, 'docker-compose.yml'), 'utf8')) as {
  services: Record<string, { build?: string | { context: string; dockerfile?: string }; environment?: Record<string, string> }>;
};

function localCopySources(dockerfile: string) {
  return dockerfile.split(/\r?\n/).flatMap((line) => {
    const instruction = line.match(/^COPY\s+(.*)$/i)?.[1];
    if (!instruction || instruction.startsWith('--from=')) return [];
    return instruction.trim().split(/\s+/).slice(0, -1);
  });
}

describe('local container build inputs', () => {
  it('forwards the implemented environment and optional access-token scopes', () => {
    expect(compose.services.api.environment?.APP_ENV).toBe('${APP_ENV:-development}');
    expect(compose.services.api.environment?.COGNITO_REQUIRED_SCOPES).toBe('${COGNITO_REQUIRED_SCOPES:-}');
  });

  it('requires separate explicit runtime and migration credentials without owner fallback', () => {
    expect(compose.services.api.environment?.DATABASE_URL).toBe('${DATABASE_URL:?Restricted runtime DATABASE_URL is required}');
    expect(compose.services.migrate.environment?.DATABASE_URL).toBe('${MIGRATION_DATABASE_URL:?Separate MIGRATION_DATABASE_URL is required}');
    expect(compose.services.api.environment?.MIGRATION_DATABASE_URL).toBeUndefined();
    expect(compose.services.api.environment?.POSTGRES_PASSWORD).toBeUndefined();
  });

  it('provisions a separate restricted login for the prepared BFF browser fixture', () => {
    const ci = load(readFileSync(resolve(root, '.github/workflows/ci.yml'), 'utf8')) as {
      jobs: { integration: { steps: { name?: string; run?: string; env?: Record<string, string> }[] } };
    };
    const steps = ci.jobs.integration.steps;
    const provisioning = steps.find((step) => step.name === 'Provision restricted browser runtime role in job-only database');
    const fixture = steps.find((step) => step.name === 'Start test-only external Cognito BFF fixture');
    expect(provisioning?.run).toContain('infra/local/runtime-role.sql');
    expect(provisioning?.env?.POSTGRES_RUNTIME_PASSWORD).toBeTruthy();
    expect(fixture?.env?.STOCKSENSE_E2E_RUNTIME_DATABASE_URL).toContain('postgres://stocksense_runtime:');
    expect(fixture?.env?.STOCKSENSE_E2E_RUNTIME_DATABASE_URL).not.toBe(fixture?.env?.STOCKSENSE_TEST_DATABASE_URL);
    const harness = readFileSync(resolve(root, 'services/api/tests/e2e/harness_test.go'), 'utf8');
    expect(harness).toContain('os.Getenv("STOCKSENSE_E2E_RUNTIME_DATABASE_URL")');
    expect(harness).not.toContain('os.Getenv("STOCKSENSE_TEST_DATABASE_URL")');
  });

  it('keeps the test database in a separate disposable Compose project', () => {
    const testCompose = load(readFileSync(resolve(root, 'infra/local/compose.test.yml'), 'utf8')) as {
      name: string; services: Record<string, { volumes?: unknown; tmpfs: string[]; ports: string[] }>;
    };
    expect(testCompose.name).toBe('stocksense-env-test');
    expect(Object.keys(testCompose.services)).toEqual(['db']);
    expect(testCompose.services.db.volumes).toBeUndefined();
    expect(testCompose.services.db.tmpfs).toContain('/var/lib/postgresql/data');
    expect(testCompose.services.db.ports).toEqual(['127.0.0.1:${POSTGRES_PORT:-55433}:5432']);
  });

  for (const [name, service] of Object.entries(compose.services)) {
    if (!service.build) continue;
    const build = typeof service.build === 'string' ? { context: service.build } : service.build;
    it(`${name} can resolve every local COPY source within its build context`, () => {
      const context = resolve(root, build.context);
      const dockerfile = readFileSync(resolve(context, build.dockerfile ?? 'Dockerfile'), 'utf8');
      for (const source of localCopySources(dockerfile)) {
        const input = resolve(context, source);
        expect(relative(context, input).startsWith('..'), `${name}: ${source} escapes build context`).toBe(false);
        expect(existsSync(input), `${name}: COPY ${source} is missing from ${context}`).toBe(true);
      }
    });
  }

  it('provides all npm workspace manifests before the web dependency install', () => {
    const dockerfile = readFileSync(resolve(root, 'apps/web/Dockerfile'), 'utf8');
    const dependencyInputs = new Set(localCopySources(dockerfile.split(/^RUN npm ci.*$/m)[0]));
    const manifest = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { workspaces: string[] };
    for (const workspace of manifest.workspaces) {
      expect(dependencyInputs.has(`${workspace}/package.json`), `npm workspace ${workspace} is unavailable to npm ci`).toBe(true);
    }
  });
});
