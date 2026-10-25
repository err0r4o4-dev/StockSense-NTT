import { App, Stack } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { StagingFoundationStack } from '../lib/staging-foundation-stack.js';
import { StagingApplicationStack } from '../lib/staging-application-stack.js';
import { StagingBootstrapStack } from '../lib/staging-bootstrap-stack.js';

describe('small staging deployment', () => {
  const app = new App();
  const foundation = new StagingFoundationStack(app, 'StagingFoundation');
  const runtime = new StagingApplicationStack(app, 'StagingApplication', { foundation });
  const bootstrap = new StagingBootstrapStack(app, 'StagingBootstrap', { foundation });
  const base = Template.fromStack(foundation);
  const application = Template.fromStack(runtime);
  const initialization = Template.fromStack(bootstrap);

  it('provides NAT egress while retaining a private, encrypted, TLS-only database', () => {
    base.resourceCountIs('AWS::EC2::NatGateway', 1);
    base.resourceCountIs('AWS::EC2::VPCEndpoint', 0);
    base.hasResourceProperties('AWS::EC2::Route', { NatGatewayId: Match.anyValue(), DestinationCidrBlock: '0.0.0.0/0' });
    base.hasResourceProperties('AWS::RDS::DBInstance', {
      DBInstanceClass: { Ref: 'DatabaseInstanceClass' }, AllocatedStorage: { Ref: 'DatabaseAllocatedStorage' }, StorageType: 'gp3',
      MultiAZ: false, PubliclyAccessible: false, StorageEncrypted: true,
      DeletionProtection: true, BackupRetentionPeriod: 7,
    });
    base.hasResourceProperties('AWS::RDS::DBParameterGroup', { Parameters: { 'rds.force_ssl': '1' } });
    base.hasResource('AWS::RDS::DBInstance', { DeletionPolicy: 'Retain', UpdateReplacePolicy: 'Retain' });
  });

  it('permits database ingress from API and migration only, never worker or public CIDRs', () => {
    const ingress = Object.values(base.findResources('AWS::EC2::SecurityGroupIngress')) as { Properties: Record<string, unknown> }[];
    const dbIngress = ingress.filter((resource) => resource.Properties.FromPort === 5432);
    expect(dbIngress).toHaveLength(2);
    const allowed = dbIngress.map((resource) => JSON.stringify(resource.Properties.SourceSecurityGroupId));
    expect(allowed).toContain(JSON.stringify(Stack.of(foundation).resolve(foundation.apiSecurityGroup.securityGroupId)));
    expect(allowed).toContain(JSON.stringify(Stack.of(foundation).resolve(foundation.migrationSecurityGroup.securityGroupId)));
    expect(allowed).not.toContain(JSON.stringify(Stack.of(foundation).resolve(foundation.workerSecurityGroup.securityGroupId)));
    expect(dbIngress.every((resource) => resource.Properties.CidrIp === undefined)).toBe(true);
    expect(ingress.filter((resource) => resource.Properties.FromPort === 8090)).toHaveLength(1);
  });

  it('does not allocate unused queues, scheduling, load balancers or a replacement identity provider', () => {
    for (const template of [base, application]) {
      for (const type of ['AWS::SQS::Queue', 'AWS::Scheduler::Schedule', 'AWS::ElasticLoadBalancingV2::LoadBalancer', 'AWS::Cognito::UserPool', 'AWS::Cognito::UserPoolClient']) {
        template.resourceCountIs(type, 0);
      }
    }
  });

  it('gives the foundation HTTP API a valid stable API Gateway name', () => {
    base.hasResourceProperties('AWS::ApiGatewayV2::Api', {
      Name: 'stocksense-staging-http-api',
      ProtocolType: 'HTTP',
    });
  });

  it('keeps API and auth paths uncached without rewriting their errors into the SPA', () => {
    base.hasResourceProperties('AWS::CloudFront::Distribution', { DistributionConfig: Match.objectLike({
      CacheBehaviors: Match.arrayWith(['/api/*', '/auth/*'].map((PathPattern) => Match.objectLike({
        PathPattern, MinTTL: 0, DefaultTTL: 0, MaxTTL: 0,
        ForwardedValues: Match.objectLike({ QueryString: true, Cookies: { Forward: 'all' }, Headers: Match.arrayWith(['Authorization', 'Origin', 'Idempotency-Key', 'X-Organization-ID']) }),
      }))),
      CustomErrorResponses: Match.absent(),
    }) });
    base.hasResourceProperties('AWS::CloudFront::Function', { FunctionCode: Match.stringLikeRegexp('uri') });
    base.hasResourceProperties('AWS::S3::Bucket', { PublicAccessBlockConfiguration: { BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true } });
  });

  it('runs one private, authenticated worker with image identity, health checks and no database environment', () => {
    application.hasResourceProperties('AWS::ECS::Service', {
      DesiredCount: 1, LaunchType: 'FARGATE',
      NetworkConfiguration: { AwsvpcConfiguration: Match.objectLike({ AssignPublicIp: 'DISABLED' }) },
      ServiceRegistries: Match.arrayWith([Match.objectLike({ RegistryArn: Match.anyValue() })]),
    });
    application.hasResourceProperties('AWS::ECS::TaskDefinition', {
      Cpu: '1024', Memory: '2048', RuntimePlatform: { CpuArchitecture: 'X86_64', OperatingSystemFamily: 'LINUX' },
      ContainerDefinitions: Match.arrayWith([Match.objectLike({
        Name: 'forecast', Image: Match.anyValue(), HealthCheck: Match.anyValue(),
        Secrets: [{ Name: 'AI_WORKER_TOKEN', ValueFrom: Match.anyValue() }],
        Environment: Match.arrayWith([{ Name: 'HOST', Value: '0.0.0.0' }, { Name: 'PORT', Value: '8090' }]),
      })]),
    });
    application.hasParameter('WorkerImageDigest', { AllowedPattern: '^sha256:[a-f0-9]{64}$' });
  });

  it('retains production auth guards, persistent sessions and limits Lambda connection fanout', () => {
    application.hasResourceProperties('AWS::Lambda::Function', {
      Runtime: 'provided.al2023', Architectures: ['arm64'], ReservedConcurrentExecutions: 2,
      MemorySize: 1024, Timeout: 29,
      VpcConfig: Match.objectLike({ SubnetIds: Match.anyValue() }),
      Environment: { Variables: Match.objectLike({
        APP_ENV: 'production', APP_ORIGIN: Match.anyValue(),
        COGNITO_ISSUER: { Ref: 'ExistingCognitoIssuer' }, COGNITO_DOMAIN: { Ref: 'ExistingCognitoDomain' },
        DATABASE_URL: Match.anyValue(), SESSION_SECRET: Match.anyValue(), AI_WORKER_TOKEN: Match.anyValue(),
        MIGRATION_DATABASE_URL: Match.absent(), POSTGRES_PASSWORD: Match.absent(),
      }) },
      Code: { S3Bucket: Match.anyValue(), S3Key: { Ref: 'ApiArtifactKey' }, S3ObjectVersion: { Ref: 'ApiArtifactVersion' } },
    });
    application.hasParameter('DatabaseUrlSecretArn', { NoEcho: true });
    application.hasParameter('ExistingCognitoIssuer', { AllowedPattern: '^https://[^/]+/[^/]+$' });
    application.hasResourceProperties('AWS::ApiGatewayV2::Route', { RouteKey: '$default', AuthorizationType: 'JWT' });
    application.hasResourceProperties('AWS::ApiGatewayV2::Route', { RouteKey: 'ANY /api/v1/{proxy+}' });
  });

  it('separates an on-demand owner migration task from application execution', () => {
    initialization.hasResourceProperties('AWS::ECS::TaskDefinition', {
      ContainerDefinitions: Match.arrayWith([Match.objectLike({
        Name: 'migrate',
        Secrets: Match.arrayWith([
          { Name: 'DATABASE_URL', ValueFrom: { Ref: 'MigrationDatabaseUrlSecretArn' } },
          { Name: 'POSTGRES_RUNTIME_PASSWORD', ValueFrom: Match.anyValue() },
        ]),
      })]),
    });
    application.resourceCountIs('AWS::ECS::Service', 1);
    initialization.hasParameter('MigrationImageDigest', { AllowedPattern: '^sha256:[a-f0-9]{64}$' });
    initialization.resourceCountIs('AWS::ECS::Service', 0);
    initialization.resourceCountIs('AWS::Lambda::Function', 0);
    expect(application.toJSON().Parameters.MigrationDatabaseUrlSecretArn).toBeUndefined();
    const worker = Object.values(application.findResources('AWS::ECS::TaskDefinition'))
      .find((resource: any) => resource.Properties.ContainerDefinitions[0].Name === 'forecast') as any;
    expect(JSON.stringify(worker)).not.toContain('MigrationDatabaseUrlSecretArn');
    const api = Object.values(application.findResources('AWS::Lambda::Function'))[0];
    expect(JSON.stringify(api)).not.toContain('MigrationDatabaseUrlSecretArn');
  });

  for (const [name, template, parameter] of [
    ['migration', initialization, 'MigrationImageDigest'],
    ['worker', application, 'WorkerImageDigest'],
  ] as const) {
    it(`uses an ECR digest reference and scoped pull permissions for the ${name}`, () => {
      const task = Object.values(template.findResources('AWS::ECS::TaskDefinition'))[0] as any;
      const image = task.Properties.ContainerDefinitions[0].Image;
      expect(image['Fn::Join'][1]).toEqual(expect.arrayContaining(['@', { Ref: parameter }]));
      template.hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: { Statement: Match.arrayWith([Match.objectLike({
          Effect: 'Allow', Action: Match.arrayWith(['ecr:GetDownloadUrlForLayer', 'ecr:BatchGetImage']),
          Resource: Match.not('*'),
        })]) },
      });
    });
  }

  it('creates bounded logs and actionable alarms without unsolicited subscriptions', () => {
    application.hasResourceProperties('AWS::Logs::LogGroup', { RetentionInDays: 14 });
    application.resourceCountIs('AWS::CloudWatch::Alarm', 3);
    application.resourceCountIs('AWS::SNS::Subscription', 0);
    application.resourceCountIs('AWS::SNS::Topic', 1);
    for (const alarm of Object.values(application.findResources('AWS::CloudWatch::Alarm')) as any[]) {
      expect(alarm.Properties.AlarmActions).toEqual([{ Ref: expect.stringMatching(/^OperationalAlerts/) }]);
      expect(alarm.Properties.OKActions).toEqual(alarm.Properties.AlarmActions);
    }
    application.hasResourceProperties('AWS::SNS::TopicPolicy', {
      PolicyDocument: { Statement: Match.arrayWith([Match.objectLike({
        Effect: 'Allow', Principal: { Service: 'cloudwatch.amazonaws.com' }, Action: 'sns:Publish',
        Resource: Match.not('*'),
        Condition: Match.objectLike({ StringEquals: { 'aws:SourceAccount': { Ref: 'AWS::AccountId' } }, ArnLike: { 'aws:SourceArn': Match.anyValue() } }),
      })]) },
    });
  });

  it('requires explicit Bedrock activation and limits the task role to Nova Micro APAC inference', () => {
    application.hasParameter('BedrockEnabled', { Default: 'false', AllowedValues: ['false', 'true'] });
    const template = application.toJSON();
    expect(template.Conditions.BedrockActive).toEqual({ 'Fn::Equals': [{ Ref: 'BedrockEnabled' }, 'true'] });
    const service = Object.values(application.findResources('AWS::ECS::Service'))[0] as any;
    // A disabled policy must not make the always-on forecasting service invalid.
    expect(JSON.stringify(service.DependsOn)).not.toContain('WorkerBedrockPolicy');
    const worker = Object.values(application.findResources('AWS::ECS::TaskDefinition'))[0] as any;
    const environment = Object.fromEntries(worker.Properties.ContainerDefinitions[0].Environment.map((x: any) => [x.Name, x.Value]));
    expect(environment.AI_EXPLANATION_PROVIDER).toEqual({ 'Fn::If': ['BedrockActive', 'bedrock', 'disabled'] });
    expect(environment.BEDROCK_LIVE_INFERENCE_ENABLED).toEqual({ Ref: 'BedrockEnabled' });
    expect(environment.BEDROCK_MODEL_ID).toBe('apac.amazon.nova-micro-v1:0');
    expect(environment.BEDROCK_INPUT_USD_PER_MILLION_TOKENS).toBe('0.047');
    expect(environment.BEDROCK_OUTPUT_USD_PER_MILLION_TOKENS).toBe('0.188');
    expect(environment.AWS_REGION).toEqual({ Ref: 'AWS::Region' });
    expect(Object.keys(environment).some((key) => /DATABASE|AWS_PROFILE|AWS_ACCESS_KEY|AWS_SECRET/.test(key))).toBe(false);
    const policies = Object.values(application.findResources('AWS::IAM::Policy')) as any[];
    const policy = policies.find((p) => JSON.stringify(p).includes('bedrock:InvokeModel'));
    expect(policy.Condition).toBe('BedrockActive');
    expect(policy.Properties.Roles).toEqual([worker.Properties.TaskRoleArn['Fn::GetAtt'] ? { Ref: worker.Properties.TaskRoleArn['Fn::GetAtt'][0] } : undefined]);
    const statements = policy.Properties.PolicyDocument.Statement;
    expect(statements).toHaveLength(2);
    expect(statements.every((s: any) => s.Action === 'bedrock:InvokeModel' && s.Effect === 'Allow')).toBe(true);
    expect(JSON.stringify(statements)).not.toContain('*');
    expect(JSON.stringify(statements[0].Resource)).toContain('inference-profile/apac.amazon.nova-micro-v1:0');
    expect(statements[1].Resource).toHaveLength(6);
    expect(JSON.stringify(statements[1].Condition)).toContain('bedrock:InferenceProfileArn');
    for (const region of ['ap-southeast-1', 'ap-southeast-2', 'ap-south-1', 'ap-northeast-1', 'ap-northeast-2', 'ap-northeast-3']) {
      expect(JSON.stringify(statements[1].Resource)).toContain(region);
    }
  });

  it('synthesizes with a one-way dependency from application to foundation', () => {
    const assembly = app.synth();
    const baseArtifact = assembly.getStackArtifact(foundation.artifactId);
    const appArtifact = assembly.getStackArtifact(runtime.artifactId);
    expect(baseArtifact.dependencies.map((dependency) => dependency.id)).not.toContain(runtime.artifactId);
    expect(appArtifact.dependencies.map((dependency) => dependency.id)).toContain(foundation.artifactId);
  });
});
