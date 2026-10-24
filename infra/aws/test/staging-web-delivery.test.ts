import { App } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { StagingWebDeliveryStack } from '../lib/staging-web-delivery-stack.js';

describe('staging frontend delivery boundary', () => {
  const template = () => Template.fromStack(new StagingWebDeliveryStack(new App(), 'Delivery', {
    env: { account: '163362228763', region: 'ap-southeast-1' },
  })).toJSON();

  it('trusts only the exact repository develop branch and STS audience', () => {
    const resources = (template().Resources ?? {}) as Record<string, { Type: string; Properties: Record<string, any> }>;
    const role = Object.values(resources).find((resource) => resource.Type === 'AWS::IAM::Role')!;
    expect(role, 'a dedicated delivery role is required').toBeDefined();
    const trust = role.Properties.AssumeRolePolicyDocument.Statement;
    expect(trust).toHaveLength(1);
    expect(trust[0].Action).toBe('sts:AssumeRoleWithWebIdentity');
    expect(trust[0].Condition).toEqual({ StringEquals: {
      'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
      'token.actions.githubusercontent.com:sub': {
        'Fn::Join': ['', ['repo:', { Ref: 'GitHubRepository' }, ':ref:refs/heads/develop']],
      },
    } });
    expect(trust[0].Principal.Federated).toEqual({ Ref: 'GitHubProvider' });
    expect(role.Properties.MaxSessionDuration).toBe(3600);
  });

  it('permits frontend object publication and invalidation only on the selected resources', () => {
    const resources = (template().Resources ?? {}) as Record<string, { Type: string; Properties: Record<string, any> }>;
    const policy = Object.values(resources).find((resource) => resource.Type === 'AWS::IAM::Policy')!;
    expect(policy, 'a resource-scoped publication policy is required').toBeDefined();
    const statements = policy.Properties.PolicyDocument.Statement;
    expect(statements).toHaveLength(2);
    const objectPolicy = statements.find((statement: any) => statement.Action.includes('s3:PutObject'));
    expect(objectPolicy.Action.sort()).toEqual(['s3:GetObject', 's3:PutObject']);
    expect(objectPolicy.Resource).toEqual({ 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':s3:::', { Ref: 'FrontendBucketName' }, '/*']] });
    const cloudfront = statements.find((statement: any) => statement.Action.includes('cloudfront:CreateInvalidation'));
    expect(cloudfront.Action.sort()).toEqual(['cloudfront:CreateInvalidation', 'cloudfront:GetDistribution', 'cloudfront:GetInvalidation']);
    expect(cloudfront.Resource).toEqual({ 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':cloudfront::163362228763:distribution/', { Ref: 'FrontendDistributionId' }]] });
    expect(statements.every((statement: any) => statement.Effect === 'Allow')).toBe(true);
  });

  it('creates only native IAM resources, without replacing foundation or accessing secrets', () => {
    const document = template();
    expect(Object.values(document.Resources ?? {}).map((resource: any) => resource.Type).sort()).toEqual([
      'AWS::IAM::OIDCProvider', 'AWS::IAM::Policy', 'AWS::IAM::Role',
    ]);
    expect(document.Parameters.GitHubRepository.AllowedPattern).not.toContain('*');
    expect(document.Parameters.GitHubRepository.AllowedValues).toEqual(['err0r4o4-dev/StockSense-NTT']);
    expect(JSON.stringify(document)).not.toMatch(/secretsmanager:|iam:PassRole|s3:Delete|s3:PutBucket|lambda:|ecs:/);
  });

  it('reuses an explicitly selected existing GitHub provider without creating a second one', () => {
    const document = Template.fromStack(new StagingWebDeliveryStack(new App(), 'ReuseDelivery', {
      existingProviderArn: 'arn:aws:iam::163362228763:oidc-provider/token.actions.githubusercontent.com',
      env: { account: '163362228763', region: 'ap-southeast-1' },
    })).toJSON();
    const resources = Object.values(document.Resources ?? {}) as { Type: string }[];
    expect(resources.filter((resource) => resource.Type === 'AWS::IAM::OIDCProvider')).toHaveLength(0);
    expect(resources.filter((resource) => resource.Type === 'AWS::IAM::Role')).toHaveLength(1);
  });
});
