import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { StockSenseStack } from '../lib/stocksense-stack.js';

describe('StockSenseStack', () => {
  const template = Template.fromStack(new StockSenseStack(new App(), 'TestStack'));

  it('keeps the database private and does not create NAT gateways', () => {
    template.hasResourceProperties('AWS::RDS::DBInstance', {
      PubliclyAccessible: false,
    });
    template.resourceCountIs('AWS::EC2::NatGateway', 0);
    template.resourceCountIs('AWS::EC2::VPCEndpoint', 3);
  });

  it('uses OAC for a private frontend bucket and routes BFF paths to an uncached API origin', () => {
    template.hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
    });
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        DefaultCacheBehavior: Match.objectLike({ ViewerProtocolPolicy: 'redirect-to-https' }),
        CacheBehaviors: Match.arrayWith([
          Match.objectLike({ PathPattern: '/api/*', TargetOriginId: 'HttpApiOrigin', MinTTL: 0, DefaultTTL: 0, MaxTTL: 0, ForwardedValues: Match.objectLike({ QueryString: true, Cookies: { Forward: 'all' } }) }),
          Match.objectLike({ PathPattern: '/auth/*', TargetOriginId: 'HttpApiOrigin', MinTTL: 0, DefaultTTL: 0, MaxTTL: 0, ForwardedValues: Match.objectLike({ QueryString: true, Cookies: { Forward: 'all' } }) }),
        ]),
      }),
    });
    template.hasResourceProperties('AWS::CloudFront::OriginAccessControl', {
      OriginAccessControlConfig: Match.objectLike({ OriginAccessControlOriginType: 's3' }),
    });
  });

  it('references an existing PKCE Cognito client and never creates a User Pool or client', () => {
    template.resourceCountIs('AWS::Cognito::UserPool', 0);
    template.resourceCountIs('AWS::Cognito::UserPoolClient', 0);
    template.resourceCountIs('AWS::Cognito::UserPoolDomain', 0);
    template.hasParameter('ExistingCognitoIssuer', { Type: 'String' });
    template.hasParameter('ExistingUserPoolClientId', { Type: 'String' });
    template.hasParameter('ExistingCognitoDomain', { Type: 'String' });
    template.hasResourceProperties('AWS::ApiGatewayV2::Authorizer', {
      AuthorizerType: 'JWT',
      JwtConfiguration: Match.objectLike({ Audience: Match.anyValue() }),
    });
  });

  it('passes the existing HTTPS Cognito domain and fail-closed production environment', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      Environment: Match.objectLike({ Variables: Match.objectLike({
        APP_ENV: 'production',
        COGNITO_ISSUER: { Ref: 'ExistingCognitoIssuer' },
        COGNITO_DOMAIN: { Ref: 'ExistingCognitoDomain' },
      }) }),
    });
  });

  it('leaves BFF routes and cookie-authenticated API traffic to Go while the fallback stays JWT protected', () => {
    for (const routeKey of ['GET /healthz', 'GET /auth/login', 'GET /auth/callback', 'POST /auth/logout']) {
      template.hasResourceProperties('AWS::ApiGatewayV2::Route', { RouteKey: routeKey });
    }
    template.hasResourceProperties('AWS::ApiGatewayV2::Route', { RouteKey: 'ANY /api/v1/{proxy+}' });
    template.hasResourceProperties('AWS::ApiGatewayV2::Route', {
      RouteKey: '$default',
      AuthorizationType: 'JWT',
    });
  });

  it('creates an auto-deploy default stage with structured access logs', () => {
    template.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
      StageName: '$default',
      AutoDeploy: true,
      AccessLogSettings: Match.objectLike({ DestinationArn: Match.anyValue(), Format: Match.anyValue() }),
    });
  });

  it('uses encrypted queues with a dead-letter queue and least-privilege API access', () => {
    template.hasResourceProperties('AWS::SQS::Queue', {
      KmsMasterKeyId: Match.anyValue(),
      ReceiveMessageWaitTimeSeconds: 20,
    });
    template.hasResourceProperties('AWS::SQS::Queue', {
      RedrivePolicy: Match.anyValue(),
    });
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: Match.objectLike({
        Statement: Match.arrayWith([
          Match.objectLike({ Action: 'secretsmanager:GetSecretValue' }),
        ]),
      }),
    });
  });

  it('dispatches forecast work through Scheduler with a dead-letter path', () => {
    template.hasResourceProperties('AWS::Scheduler::Schedule', {
      FlexibleTimeWindow: { Mode: 'OFF' },
      State: 'DISABLED',
      Target: Match.objectLike({ DeadLetterConfig: Match.anyValue() }),
    });
  });
});
