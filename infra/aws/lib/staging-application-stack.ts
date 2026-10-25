import * as cdk from 'aws-cdk-lib';
import * as apigateway from 'aws-cdk-lib/aws-apigatewayv2';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as discovery from 'aws-cdk-lib/aws-servicediscovery';
import * as sns from 'aws-cdk-lib/aws-sns';
import { Construct } from 'constructs';
import { StagingFoundationStack } from './staging-foundation-stack.js';

interface StagingApplicationProps extends cdk.StackProps { foundation: StagingFoundationStack }

export class StagingApplicationStack extends cdk.Stack {
  constructor(scope: Construct, id: string, { foundation, ...props }: StagingApplicationProps) {
    super(scope, id, props);
    cdk.Tags.of(this).add('Environment', 'staging');
    cdk.Tags.of(this).add('Application', 'StockSense');
    const parameter = (name: string, description: string, extra: Partial<cdk.CfnParameterProps> = {}) =>
      new cdk.CfnParameter(this, name, { type: 'String', description, minLength: 1, ...extra }).valueAsString;
    const issuer = parameter('ExistingCognitoIssuer', 'Exact existing staging Cognito issuer.', { allowedPattern: '^https://[^/]+/[^/]+$' });
    const client = parameter('ExistingUserPoolClientId', 'Existing public PKCE app client, no client secret.');
    const domain = parameter('ExistingCognitoDomain', 'Exact HTTPS managed-login origin, without trailing slash.', { allowedPattern: '^https://[^/]+$' });
    const scopes = parameter('CognitoRequiredScopes', 'Space-separated required access-token scopes; explicitly review before deployment.', { default: '', minLength: 0 });
    const secretArn = (name: string, description: string) => parameter(name, description, {
      noEcho: true, allowedPattern: '^arn:[^:]+:secretsmanager:[^:]+:[0-9]{12}:secret:.+$',
    });
    const runtimeUrlArn = secretArn('DatabaseUrlSecretArn', 'Complete verified-TLS DATABASE_URL for stocksense_runtime only, never owner credentials.');
    const artifactKey = parameter('ApiArtifactKey', 'Reviewed arm64 Lambda bootstrap zip key in foundation artifacts bucket.');
    const artifactVersion = parameter('ApiArtifactVersion', 'Immutable S3 object version for the reviewed Lambda zip.');
    const imageDigest = (name: string) => parameter(name, 'Reviewed Linux x86_64 image digest in the foundation repository.', { allowedPattern: '^sha256:[a-f0-9]{64}$' });
    const workerDigest = imageDigest('WorkerImageDigest');
    const bedrockEnabled = parameter('BedrockEnabled', 'Explicit approval for paid Nova Micro APAC inference on the private worker.', {
      default: 'false', allowedValues: ['false', 'true'],
    });
    const bedrockActive = new cdk.CfnCondition(this, 'BedrockActive', {
      expression: cdk.Fn.conditionEquals(bedrockEnabled, 'true'),
    });
    const modelId = 'apac.amazon.nova-micro-v1:0';
    const profileArn = this.formatArn({ service: 'bedrock', resource: 'inference-profile', resourceName: modelId, arnFormat: cdk.ArnFormat.SLASH_RESOURCE_NAME });
    const origin = cdk.Fn.join('', ['https://', foundation.distribution.attrDomainName]);
    const cluster = foundation.cluster;
    const logGroup = (name: string) => new logs.LogGroup(this, name, {
      retention: logs.RetentionDays.TWO_WEEKS, removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    const workerLogs = logGroup('WorkerLogs');
    const workerTask = new ecs.FargateTaskDefinition(this, 'WorkerTask', {
      cpu: 1024, memoryLimitMiB: 2048,
      runtimePlatform: { cpuArchitecture: ecs.CpuArchitecture.X86_64, operatingSystemFamily: ecs.OperatingSystemFamily.LINUX },
    });
    // Verified profile destinations. Recheck AWS GetInferenceProfile before changing
    // model, routing or the matching regional price snapshot.
    const bedrockPolicy = new iam.Policy(this, 'WorkerBedrockPolicy', {
      statements: [
        new iam.PolicyStatement({ actions: ['bedrock:InvokeModel'], resources: [profileArn] }),
        new iam.PolicyStatement({
          actions: ['bedrock:InvokeModel'],
          resources: ['ap-southeast-1', 'ap-southeast-2', 'ap-south-1', 'ap-northeast-1', 'ap-northeast-2', 'ap-northeast-3'].map((region) =>
            this.formatArn({ service: 'bedrock', region, account: '', resource: 'foundation-model', resourceName: 'amazon.nova-micro-v1:0', arnFormat: cdk.ArnFormat.SLASH_RESOURCE_NAME })),
          conditions: { StringEquals: { 'bedrock:InferenceProfileArn': profileArn } },
        }),
      ],
    });
    bedrockPolicy.attachToRole(workerTask.taskRole);
    (bedrockPolicy.node.defaultChild as iam.CfnPolicy).cfnOptions.condition = bedrockActive;
    workerTask.addContainer('forecast', {
      // Digest parameters are unresolved during synth, so preserve @ explicitly.
      containerName: 'forecast', image: ecs.ContainerImage.fromRegistry(`${foundation.workerRepository.repositoryUri}@${workerDigest}`),
      environment: {
        HOST: '0.0.0.0', PORT: '8090', AWS_REGION: this.region,
        AI_EXPLANATION_PROVIDER: cdk.Fn.conditionIf(bedrockActive.logicalId, 'bedrock', 'disabled').toString(),
        BEDROCK_LIVE_INFERENCE_ENABLED: bedrockEnabled, BEDROCK_MODEL_ID: modelId,
        BEDROCK_INPUT_USD_PER_MILLION_TOKENS: '0.047', BEDROCK_OUTPUT_USD_PER_MILLION_TOKENS: '0.188',
      },
      secrets: { AI_WORKER_TOKEN: ecs.Secret.fromSecretsManager(foundation.workerToken) },
      portMappings: [{ containerPort: 8090 }],
      logging: ecs.LogDrivers.awsLogs({ streamPrefix: 'forecast', logGroup: workerLogs }),
      healthCheck: {
        command: ['CMD', 'python', '-c', 'import urllib.request; urllib.request.urlopen("http://127.0.0.1:8090/healthz", timeout=3).close()'],
        interval: cdk.Duration.seconds(30), timeout: cdk.Duration.seconds(5), retries: 3, startPeriod: cdk.Duration.seconds(60),
      },
    });
    foundation.workerRepository.grantPull(workerTask.obtainExecutionRole());
    const worker = new ecs.FargateService(this, 'WorkerService', {
      cluster, taskDefinition: workerTask, desiredCount: 1, assignPublicIp: false,
      securityGroups: [foundation.workerSecurityGroup], vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      cloudMapOptions: { cloudMapNamespace: foundation.namespace, name: 'forecast', dnsRecordType: discovery.DnsRecordType.A, dnsTtl: cdk.Duration.seconds(10) },
      circuitBreaker: { rollback: true }, minHealthyPercent: 0, maxHealthyPercent: 100,
    });
    const apiRole = new iam.Role(this, 'ApiRole', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
      managedPolicies: [iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaVPCAccessExecutionRole')],
    });
    // Resolve secret ARNs inside this stack. Never export resolved secret values.
    const secretValue = (arn: string) => cdk.Fn.sub('{{resolve:secretsmanager:${SecretArn}:SecretString}}', { SecretArn: arn });
    const api = new lambda.CfnFunction(this, 'ApiFunction', {
      role: apiRole.roleArn, runtime: 'provided.al2023', handler: 'bootstrap', architectures: ['arm64'],
      memorySize: 1024, timeout: 29, reservedConcurrentExecutions: 2,
      code: { s3Bucket: foundation.artifacts.bucketName, s3Key: artifactKey, s3ObjectVersion: artifactVersion },
      vpcConfig: { securityGroupIds: [foundation.apiSecurityGroup.securityGroupId], subnetIds: foundation.vpc.privateSubnets.map((subnet) => subnet.subnetId) },
      environment: { variables: {
        APP_ENV: 'production', APP_ORIGIN: origin, COGNITO_ISSUER: issuer, COGNITO_CLIENT_ID: client,
        COGNITO_DOMAIN: domain, COGNITO_REQUIRED_SCOPES: scopes,
        DATABASE_URL: secretValue(runtimeUrlArn), SESSION_SECRET: secretValue(foundation.sessionSecret.secretArn),
        AI_WORKER_TOKEN: secretValue(foundation.workerToken.secretArn),
        AI_WORKER_URL: 'http://forecast.staging.stocksense.internal:8090',
      } },
    });
    api.addResourceDependency(worker.node.defaultChild as ecs.CfnService);
    const apiLogs = new logs.LogGroup(this, 'ApiLogs', {
      logGroupName: cdk.Fn.join('', ['/aws/lambda/', api.ref]), retention: logs.RetentionDays.TWO_WEEKS,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    const integration = new apigateway.CfnIntegration(this, 'Integration', {
      apiId: foundation.api.ref, integrationType: 'AWS_PROXY', integrationUri: api.attrArn,
      payloadFormatVersion: '2.0', timeoutInMillis: 29_000,
    });
    const authorizer = new apigateway.CfnAuthorizer(this, 'Authorizer', {
      apiId: foundation.api.ref, authorizerType: 'JWT', identitySource: ['$request.header.Authorization'],
      jwtConfiguration: { audience: [client], issuer }, name: 'staging-cognito',
    });
    const target = cdk.Fn.join('', ['integrations/', integration.ref]);
    new apigateway.CfnRoute(this, 'FallbackRoute', {
      apiId: foundation.api.ref, routeKey: '$default', target, authorizationType: 'JWT', authorizerId: authorizer.ref,
    });
    for (const [index, routeKey] of ['GET /healthz', 'GET /auth/login', 'GET /auth/callback', 'POST /auth/logout', 'ANY /api/v1/{proxy+}'].entries()) {
      new apigateway.CfnRoute(this, `Route${index}`, { apiId: foundation.api.ref, routeKey, target });
    }
    new lambda.CfnPermission(this, 'ApiInvoke', {
      action: 'lambda:InvokeFunction', functionName: api.ref, principal: 'apigateway.amazonaws.com',
      sourceArn: this.formatArn({ service: 'execute-api', resource: foundation.api.ref, resourceName: '*', arnFormat: cdk.ArnFormat.SLASH_RESOURCE_NAME }),
    });
    const accessLogs = logGroup('ApiAccessLogs');
    new apigateway.CfnStage(this, 'Stage', {
      apiId: foundation.api.ref, stageName: '$default', autoDeploy: true,
      defaultRouteSettings: { throttlingRateLimit: 5, throttlingBurstLimit: 10 },
      accessLogSettings: { destinationArn: accessLogs.logGroupArn, format: '{"requestId":"$context.requestId","routeKey":"$context.routeKey","status":"$context.status","responseLength":"$context.responseLength"}' },
    });
    const apiErrors = new cloudwatch.Alarm(this, 'ApiErrors', {
      metric: new cloudwatch.Metric({ namespace: 'AWS/Lambda', metricName: 'Errors', dimensionsMap: { FunctionName: api.ref }, statistic: 'Sum', period: cdk.Duration.minutes(5) }),
      threshold: 1, evaluationPeriods: 1, treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    const databaseStorage = new cloudwatch.Alarm(this, 'DatabaseStorage', {
      metric: foundation.database.metricFreeStorageSpace(), threshold: 2 * 1024 ** 3, evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.LESS_THAN_THRESHOLD,
    });
    const workerMemory = new cloudwatch.Alarm(this, 'WorkerMemory', { metric: worker.metricMemoryUtilization(), threshold: 85, evaluationPeriods: 2 });
    const alerts = new sns.Topic(this, 'OperationalAlerts', { enforceSSL: true });
    const alarms = [apiErrors, databaseStorage, workerMemory];
    alerts.addToResourcePolicy(new iam.PolicyStatement({
      principals: [new iam.ServicePrincipal('cloudwatch.amazonaws.com')], actions: ['sns:Publish'], resources: [alerts.topicArn],
      conditions: {
        StringEquals: { 'aws:SourceAccount': this.account },
        ArnLike: { 'aws:SourceArn': [this.stackName, 'StockSenseStagingForecast'].map((name) => this.formatArn({ service: 'cloudwatch', resource: 'alarm', resourceName: `${name}-*`, arnFormat: cdk.ArnFormat.COLON_RESOURCE_NAME })) },
      },
    }));
    for (const alarm of alarms) {
      const resource = alarm.node.defaultChild as cloudwatch.CfnAlarm;
      resource.alarmActions = [alerts.topicArn];
      resource.okActions = [alerts.topicArn];
    }
    for (const [name, value] of Object.entries({
      FrontendOrigin: origin, ClusterName: cluster.clusterName, WorkerServiceName: worker.serviceName,
      OperationalAlertsTopicArn: alerts.topicArn,
      ApplicationSubnetIds: foundation.vpc.privateSubnets.map((subnet) => subnet.subnetId).join(','), ApiLogGroupName: apiLogs.logGroupName,
    })) new cdk.CfnOutput(this, name, { value });
  }
}
