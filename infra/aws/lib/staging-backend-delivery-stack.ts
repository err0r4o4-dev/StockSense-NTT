import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export class StagingBackendDeliveryStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: cdk.StackProps = {}) {
    super(scope, id, props);
    const target = JSON.parse(readFileSync(resolve(__dirname, '../staging-backend-target.json'), 'utf8')) as {
      account: string; region: string; artifactsBucket: string; workerRepository: string; migrationRepository: string;
    };
    cdk.Tags.of(this).add('Application', 'StockSense');
    cdk.Tags.of(this).add('Environment', 'staging');
    const role = new iam.Role(this, 'BackendArtifactPublisher', {
      description: 'GitHub develop-only staging artifact preparation; no runtime deployment or database access.',
      maxSessionDuration: cdk.Duration.hours(1),
      assumedBy: new iam.FederatedPrincipal(`arn:aws:iam::${target.account}:oidc-provider/token.actions.githubusercontent.com`, {
        StringEquals: {
          'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
          'token.actions.githubusercontent.com:sub': 'repo:err0r4o4-dev@223836157/StockSense-NTT@1422569729:ref:refs/heads/develop',
        },
      }, 'sts:AssumeRoleWithWebIdentity'),
    });
    role.addToPolicy(new iam.PolicyStatement({
      actions: ['s3:GetObject', 's3:GetObjectVersion', 's3:PutObject'],
      resources: [`arn:aws:s3:::${target.artifactsBucket}/staging-releases/*`],
    }));
    role.addToPolicy(new iam.PolicyStatement({ actions: ['ecr:GetAuthorizationToken'], resources: ['*'] }));
    role.addToPolicy(new iam.PolicyStatement({
      actions: [
        'ecr:BatchCheckLayerAvailability', 'ecr:InitiateLayerUpload', 'ecr:UploadLayerPart',
        'ecr:CompleteLayerUpload', 'ecr:PutImage', 'ecr:BatchGetImage',
        'ecr:DescribeRepositories', 'ecr:DescribeImages', 'ecr:DescribeImageScanFindings',
      ],
      resources: [target.workerRepository, target.migrationRepository].map((repository) =>
        `arn:aws:ecr:${target.region}:${target.account}:repository/${repository}`),
    }));
    new cdk.CfnOutput(this, 'BackendArtifactPublisherRoleArn', { value: role.roleArn });
  }
}
