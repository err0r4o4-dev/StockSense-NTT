import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const { load } = createRequire(__filename)('js-yaml') as { load: (source: string) => any };
const workflow = () => load(readFileSync(resolve(__dirname, '../../../.github/workflows/deploy-staging-web.yml'), 'utf8'));

describe('manual frontend release credentials', () => {
  it('cannot deploy on push, pull requests or a non-develop dispatch', () => {
    const release = workflow();
    expect(Object.keys(release.on)).toEqual(['workflow_dispatch']);
    expect(release.permissions).toEqual({});
    expect(release.jobs.deploy.if).toContain("github.ref == 'refs/heads/develop'");
    expect(release.jobs.deploy.if).toContain("github.event_name == 'workflow_dispatch'");
    expect(release.jobs.deploy.needs).toBe('verify-build');
    expect(release.concurrency['cancel-in-progress']).toBe(false);
  });

  it('keeps build/test code in a separate job without AWS credentials or OIDC permission', () => {
    const release = workflow();
    const build = release.jobs['verify-build'];
    expect(build.permissions).toEqual({ contents: 'read' });
    expect(build.steps.some((step: any) => step.uses?.startsWith('aws-actions/'))).toBe(false);
    expect(release.jobs.deploy.permissions).toEqual({ contents: 'read', 'id-token': 'write' });
    const credentials = release.jobs.deploy.steps.find((step: any) => step.uses?.startsWith('aws-actions/configure-aws-credentials@'));
    expect(credentials.with['role-to-assume']).toBe('${{ vars.STAGING_WEB_ROLE_ARN }}');
    expect(credentials.with['allowed-account-ids']).toBe('163362228763');
    expect(credentials.with['aws-access-key-id']).toBeUndefined();
    expect(credentials.with['aws-secret-access-key']).toBeUndefined();
    expect(release.jobs.deploy.environment).toBeUndefined(); // OIDC subject is bound to the branch.
  });

  it('pins every external action to an immutable commit', () => {
    for (const job of Object.values(workflow().jobs) as { steps: { uses?: string }[] }[]) {
      for (const step of job.steps) if (step.uses) expect(step.uses).toMatch(/^[\w-]+\/[\w-]+@[a-f0-9]{40}$/);
    }
  });
});
