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

  it('derives both fallback URLs from the configured database and user', () => {
    for (const service of ['api', 'migrate']) {
      const url = compose.services[service].environment?.DATABASE_URL;
      expect(url).toContain('${POSTGRES_USER:-stocksense}');
      expect(url).toContain('${POSTGRES_DB:-stocksense}');
    }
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
