import { App } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { StagingBackendDeliveryStack } from '../lib/staging-backend-delivery-stack.js';

const { load } = createRequire(__filename)('js-yaml') as { load: (source: string) => any };
describe('staging backend artifact boundary', () => {
  it('creates only a dedicated role/policy using the existing exact repository OIDC identity', () => {
    const template = Template.fromStack(new StagingBackendDeliveryStack(new App(), 'Backend', {
      env: { account: '163362228763', region: 'ap-southeast-1' },
    })).toJSON();
    const resources = Object.values(template.Resources) as any[];
    expect(resources.map((r) => r.Type).sort()).toEqual(['AWS::IAM::Policy', 'AWS::IAM::Role']);
    const role = resources.find((r) => r.Type === 'AWS::IAM::Role').Properties;
    expect(role.AssumeRolePolicyDocument.Statement[0].Condition).toEqual({ StringEquals: {
      'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
      'token.actions.githubusercontent.com:sub': 'repo:err0r4o4-dev@223836157/StockSense-NTT@1422569729:ref:refs/heads/develop',
    } });
    const statements = resources.find((r) => r.Type === 'AWS::IAM::Policy').Properties.PolicyDocument.Statement;
    const actions = statements.flatMap((s: any) => Array.isArray(s.Action) ? s.Action : [s.Action]);
    expect(actions.some((a: string) => /^(iam|lambda|ecs|cloudformation|secretsmanager|rds|cloudfront):/.test(a))).toBe(false);
    expect(actions.some((a: string) => a.includes('*') || a.includes('Delete'))).toBe(false);
    expect(statements.filter((s: any) => s.Resource === '*').map((s: any) => s.Action)).toEqual(['ecr:GetAuthorizationToken']);
    expect(JSON.stringify(statements.find((s: any) => s.Action.includes('s3:PutObject')).Resource)).toContain('/staging-releases/*');
    const ecr = statements.find((s: any) => s.Action.includes('ecr:PutImage'));
    expect(ecr.Resource).toHaveLength(2);
    expect(JSON.stringify(ecr.Resource)).not.toContain('repository/*');
  });
  it('requires an explicit source and keeps all builds outside the OIDC publication job', () => {
    const workflow = load(readFileSync(resolve(__dirname, '../../../.github/workflows/prepare-staging-backend.yml'), 'utf8'));
    expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch']);
    expect(workflow.on.workflow_dispatch.inputs.source_sha.required).toBe(true);
    expect(workflow.on.workflow_dispatch.inputs.source_sha.default).toBeUndefined();
    expect(workflow.permissions).toEqual({});
    expect(workflow.jobs.build.permissions).toEqual({ contents: 'read' });
    expect(workflow.jobs.publish.needs).toBe('build');
    expect(workflow.jobs.publish.permissions).toEqual({ contents: 'read', 'id-token': 'write' });
    expect(workflow.jobs.publish.if).toContain("github.ref == 'refs/heads/develop'");
    expect(workflow.concurrency['cancel-in-progress']).toBe(false);
    expect(workflow.jobs.publish.environment).toBeUndefined();
    for (const job of Object.values(workflow.jobs) as any[]) for (const step of job.steps) {
      if (step.uses) expect(step.uses).toMatch(/^[\w-]+\/[\w-]+@[a-f0-9]{40}$/);
    }
    expect(workflow.jobs.build.steps.some((s: any) => s.uses?.startsWith('aws-actions/'))).toBe(false);
    expect(workflow.jobs.publish.steps.some((s: any) => /docker\s+(run|build)|npm ci|go test|pytest/.test(s.run ?? ''))).toBe(false);
  });
});
