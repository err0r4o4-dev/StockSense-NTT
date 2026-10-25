import { App } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { it } from 'vitest';
import { StagingFoundationStack } from '../lib/staging-foundation-stack.js';

it('allows an explicit capacity upgrade without replacing or exposing the database', () => {
 const template = Template.fromStack(new StagingFoundationStack(new App(), 'Capacity'));
 template.hasParameter('DatabaseInstanceClass', { Default: 'db.t4g.micro' });
 template.hasParameter('DatabaseAllocatedStorage', { Default: 20, MinValue: 20, MaxValue: 1024 });
 template.hasResourceProperties('AWS::RDS::DBInstance', {
  DBInstanceClass: { Ref: 'DatabaseInstanceClass' }, AllocatedStorage: { Ref: 'DatabaseAllocatedStorage' },
  PubliclyAccessible: false, DeletionProtection: true, StorageEncrypted: true,
 });
 template.hasResource('AWS::RDS::DBInstance', { DeletionPolicy: 'Retain', UpdateReplacePolicy: 'Retain' });
});
