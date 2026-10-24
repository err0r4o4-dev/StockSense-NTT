import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';

interface DeliveryProps extends cdk.StackProps { existingProviderArn?: string }
export class StagingWebDeliveryStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: DeliveryProps = {}) {
    const { existingProviderArn, ...stackProps } = props;
    super(scope, id, stackProps);
    cdk.Tags.of(this).add('Application', 'StockSense');
    cdk.Tags.of(this).add('Environment', 'staging');
    const repository = new cdk.CfnParameter(this, 'GitHubRepository', {
      type: 'String', default: 'err0r4o4-dev/StockSense-NTT',
      allowedValues: ['err0r4o4-dev/StockSense-NTT'],
      allowedPattern: '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$',
      description: 'Exact private repository allowed to publish the staging frontend.',
    });
    const bucket = new cdk.CfnParameter(this, 'FrontendBucketName', {
      type: 'String', allowedPattern: '^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$',
      description: 'Existing staging frontend bucket. This stack never changes that bucket.',
    });
    const distribution = new cdk.CfnParameter(this, 'FrontendDistributionId', {
      type: 'String', allowedPattern: '^[A-Z0-9]{8,32}$',
      description: 'Existing staging CloudFront distribution ID.',
    });
    // Native resource: no thumbprint-fetching Lambda or additional execution role.
    const providerArn = existingProviderArn ?? new iam.CfnOIDCProvider(this, 'GitHubProvider', {
      url: 'https://token.actions.githubusercontent.com', clientIdList: ['sts.amazonaws.com'],
    }).ref;
    const role = new iam.Role(this, 'FrontendPublisher', {
      description: 'GitHub develop-only StockSense staging frontend publisher; no application or database access.',
      maxSessionDuration: cdk.Duration.hours(1),
      assumedBy: new iam.FederatedPrincipal(providerArn, { StringEquals: {
        'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
        // Verified through GitHub's OIDC customization API and repository IDs.
        // This repository uses immutable subjects; name-only subjects do not match.
        'token.actions.githubusercontent.com:sub': 'repo:err0r4o4-dev@223836157/StockSense-NTT@1422569729:ref:refs/heads/develop',
      } }, 'sts:AssumeRoleWithWebIdentity'),
    });
    role.addToPolicy(new iam.PolicyStatement({
      actions: ['s3:GetObject', 's3:PutObject'],
      resources: [cdk.Fn.join('', ['arn:', this.partition, ':s3:::', bucket.valueAsString, '/*'])],
    }));
    role.addToPolicy(new iam.PolicyStatement({
      actions: ['cloudfront:GetDistribution', 'cloudfront:CreateInvalidation', 'cloudfront:GetInvalidation'],
      resources: [this.formatArn({ service: 'cloudfront', region: '', resource: 'distribution', resourceName: distribution.valueAsString })],
    }));
    new cdk.CfnOutput(this, 'FrontendPublisherRoleArn', { value: role.roleArn });
    new cdk.CfnOutput(this, 'GitHubOidcProviderArn', { value: providerArn });
    new cdk.CfnOutput(this, 'PublisherRepository', { value: repository.valueAsString });
  }
}
