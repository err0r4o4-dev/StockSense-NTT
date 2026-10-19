import * as cdk from 'aws-cdk-lib';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as rds from 'aws-cdk-lib/aws-rds';
import * as scheduler from 'aws-cdk-lib/aws-scheduler';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import { Construct } from 'constructs';

export class StockSenseStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    const appOrigin = new cdk.CfnParameter(this, 'AppOrigin', {
      default: 'http://localhost:5173',
      description: 'Exact SPA origin allowed by Cognito and API CORS.',
    });
    const cognitoDomainPrefix = new cdk.CfnParameter(this, 'CognitoDomainPrefix', {
      description: 'Globally unique Cognito hosted UI domain prefix.',
    });
    const apiArtifactBucket = new cdk.CfnParameter(this, 'ApiArtifactBucket', {
      description: 'S3 bucket containing the packaged Go Lambda bootstrap artifact.',
    });
    const apiArtifactKey = new cdk.CfnParameter(this, 'ApiArtifactKey', {
      description: 'S3 key of the packaged Go Lambda bootstrap artifact zip.',
    });
    const databaseUrlSecretArn = new cdk.CfnParameter(this, 'DatabaseUrlSecretArn', {
      description: 'Secrets Manager ARN whose plain SecretString is the API DATABASE_URL.',
      noEcho: true,
    });
    const aiWorkerTokenSecretArn = new cdk.CfnParameter(this, 'AiWorkerTokenSecretArn', {
      description: 'Secrets Manager ARN whose plain SecretString is AI_WORKER_TOKEN.',
      noEcho: true,
    });
    const sessionSecretArn = new cdk.CfnParameter(this, 'SessionSecretArn', {
      description: 'Secrets Manager ARN whose plain SecretString is SESSION_SECRET.',
      noEcho: true,
    });
    const aiWorkerUrl = new cdk.CfnParameter(this, 'AiWorkerUrl', {
      description: 'Private worker URL that implements the authenticated /forecast contract.',
    });
    const api = new apigwv2.CfnApi(this, 'HttpApi', {
      protocolType: 'HTTP',
      corsConfiguration: { allowOrigins: [appOrigin.valueAsString], allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'], allowHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key', 'X-Organization-ID'] },
    });

    const frontendBucket = new s3.Bucket(this, 'FrontendBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      versioned: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      autoDeleteObjects: false,
    });
    const originAccessControl = new cloudfront.CfnOriginAccessControl(this, 'FrontendOac', {
      originAccessControlConfig: {
        name: `${cdk.Names.uniqueId(frontendBucket)}-oac`,
        originAccessControlOriginType: 's3',
        signingBehavior: 'always',
        signingProtocol: 'sigv4',
      },
    });
    const distribution = new cloudfront.CfnDistribution(this, 'FrontendDistribution', {
      distributionConfig: {
        enabled: true,
        defaultRootObject: 'index.html',
        httpVersion: 'http2and3',
        origins: [{
          domainName: frontendBucket.bucketRegionalDomainName,
          id: 'FrontendS3Origin',
          originAccessControlId: originAccessControl.attrId,
          s3OriginConfig: { originAccessIdentity: '' },
        }, {
          domainName: cdk.Fn.select(2, cdk.Fn.split('/', api.attrApiEndpoint)),
          id: 'HttpApiOrigin',
          customOriginConfig: { originProtocolPolicy: 'https-only', originSslProtocols: ['TLSv1.2'] },
        }],
        defaultCacheBehavior: {
          targetOriginId: 'FrontendS3Origin',
          viewerProtocolPolicy: 'redirect-to-https',
          allowedMethods: ['GET', 'HEAD', 'OPTIONS'],
          cachedMethods: ['GET', 'HEAD', 'OPTIONS'],
          compress: true,
          forwardedValues: { queryString: false, cookies: { forward: 'none' } },
        },
        cacheBehaviors: ['/api/*', '/auth/*'].map((pathPattern) => ({
          pathPattern,
          targetOriginId: 'HttpApiOrigin',
          viewerProtocolPolicy: 'redirect-to-https',
          allowedMethods: ['GET', 'HEAD', 'OPTIONS', 'PUT', 'PATCH', 'POST', 'DELETE'],
          cachedMethods: ['GET', 'HEAD', 'OPTIONS'],
          minTtl: 0,
          defaultTtl: 0,
          maxTtl: 0,
          forwardedValues: { queryString: true, cookies: { forward: 'all' }, headers: ['Authorization', 'Origin', 'Content-Type', 'Idempotency-Key', 'X-Organization-ID'] },
        })),
      },
    });
    frontendBucket.addToResourcePolicy(new iam.PolicyStatement({
      principals: [new iam.ServicePrincipal('cloudfront.amazonaws.com')],
      actions: ['s3:GetObject'],
      resources: [frontendBucket.arnForObjects('*')],
      conditions: {
        StringEquals: {
          'AWS:SourceArn': cdk.Stack.of(this).formatArn({
            service: 'cloudfront',
            region: '',
            resource: 'distribution',
            resourceName: distribution.ref,
          }),
        },
      },
    }));

    const userPool = new cognito.UserPool(this, 'UserPool', {
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      passwordPolicy: { minLength: 14, requireDigits: true, requireLowercase: true, requireUppercase: true, requireSymbols: true },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    const userPoolClient = userPool.addClient('SpaClient', {
      generateSecret: false,
      preventUserExistenceErrors: true,
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [cognito.OAuthScope.OPENID, cognito.OAuthScope.EMAIL, cognito.OAuthScope.PROFILE],
        callbackUrls: [cdk.Fn.join('', [appOrigin.valueAsString, '/auth/callback'])],
        logoutUrls: [cdk.Fn.join('', [appOrigin.valueAsString, '/'])],
      },
    });
    new cognito.CfnUserPoolDomain(this, 'UserPoolDomain', {
      domain: cognitoDomainPrefix.valueAsString,
      userPoolId: userPool.userPoolId,
    });

    const vpc = new ec2.Vpc(this, 'ApplicationVpc', {
      maxAzs: 2,
      natGateways: 0,
      subnetConfiguration: [{ name: 'isolated', subnetType: ec2.SubnetType.PRIVATE_ISOLATED }],
    });
    const lambdaSecurityGroup = new ec2.SecurityGroup(this, 'ApiLambdaSecurityGroup', { vpc, allowAllOutbound: true });
    const databaseSecurityGroup = new ec2.SecurityGroup(this, 'DatabaseSecurityGroup', { vpc, allowAllOutbound: false });
    databaseSecurityGroup.addIngressRule(lambdaSecurityGroup, ec2.Port.tcp(5432), 'API Lambda to PostgreSQL');
    const database = new rds.DatabaseInstance(this, 'Database', {
      engine: rds.DatabaseInstanceEngine.postgres({ version: rds.PostgresEngineVersion.VER_16 }),
      vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
      securityGroups: [databaseSecurityGroup],
      credentials: rds.Credentials.fromGeneratedSecret('stocksense_admin'),
      databaseName: 'stocksense',
      multiAz: true,
      publiclyAccessible: false,
      deletionProtection: true,
      backupRetention: cdk.Duration.days(7),
      storageEncrypted: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    const endpointSecurityGroup = new ec2.SecurityGroup(this, 'EndpointSecurityGroup', { vpc });
    endpointSecurityGroup.addIngressRule(lambdaSecurityGroup, ec2.Port.tcp(443), 'Lambda access to interface endpoints');
    for (const service of [ec2.InterfaceVpcEndpointAwsService.SECRETS_MANAGER, ec2.InterfaceVpcEndpointAwsService.SQS, ec2.InterfaceVpcEndpointAwsService.COGNITO_IDP]) {
      vpc.addInterfaceEndpoint(`Endpoint${service.shortName}`, { service, privateDnsEnabled: true, securityGroups: [endpointSecurityGroup] });
    }

    const queueKey = new kms.Key(this, 'QueueKey', { enableKeyRotation: true, removalPolicy: cdk.RemovalPolicy.RETAIN });
    const deadLetterQueue = new sqs.Queue(this, 'ForecastDeadLetterQueue', {
      encryption: sqs.QueueEncryption.KMS,
      encryptionMasterKey: queueKey,
      retentionPeriod: cdk.Duration.days(14),
      enforceSSL: true,
    });
    const forecastQueue = new sqs.Queue(this, 'ForecastQueue', {
      encryption: sqs.QueueEncryption.KMS,
      encryptionMasterKey: queueKey,
      receiveMessageWaitTime: cdk.Duration.seconds(20),
      visibilityTimeout: cdk.Duration.minutes(5),
      deadLetterQueue: { queue: deadLetterQueue, maxReceiveCount: 5 },
      enforceSSL: true,
    });
    const schedulerRole = new iam.Role(this, 'ForecastSchedulerRole', {
      assumedBy: new iam.ServicePrincipal('scheduler.amazonaws.com'),
    });
    forecastQueue.grantSendMessages(schedulerRole);
    deadLetterQueue.grantSendMessages(schedulerRole);
    new scheduler.CfnSchedule(this, 'ForecastSchedule', {
      flexibleTimeWindow: { mode: 'OFF' },
      scheduleExpression: 'rate(1 day)',
      state: 'DISABLED',
      target: {
        arn: forecastQueue.queueArn,
        roleArn: schedulerRole.roleArn,
        input: '{"type":"forecast.refresh"}',
        deadLetterConfig: { arn: deadLetterQueue.queueArn },
      },
    });

    const apiRole = new iam.Role(this, 'ApiRole', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
      managedPolicies: [iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaVPCAccessExecutionRole')],
    });
    apiRole.addToPolicy(new iam.PolicyStatement({ actions: ['secretsmanager:GetSecretValue'], resources: [databaseUrlSecretArn.valueAsString, aiWorkerTokenSecretArn.valueAsString, sessionSecretArn.valueAsString] }));
    forecastQueue.grantSendMessages(apiRole);
    const apiFunction = new lambda.CfnFunction(this, 'ApiFunction', {
      functionName: `${this.stackName}-api`,
      role: apiRole.roleArn,
      runtime: 'provided.al2023',
      handler: 'bootstrap',
      architectures: ['arm64'],
      memorySize: 1024,
      timeout: 29,
      tracingConfig: { mode: 'Active' },
      vpcConfig: { securityGroupIds: [lambdaSecurityGroup.securityGroupId], subnetIds: vpc.isolatedSubnets.map((subnet) => subnet.subnetId) },
      code: { s3Bucket: apiArtifactBucket.valueAsString, s3Key: apiArtifactKey.valueAsString },
      environment: { variables: {
        PORT: '8080',
        APP_ENV: 'production',
        DATABASE_URL: cdk.Fn.sub('{{resolve:secretsmanager:${DatabaseUrlSecretArn}:SecretString}}', { DatabaseUrlSecretArn: databaseUrlSecretArn.valueAsString }),
        AI_WORKER_URL: aiWorkerUrl.valueAsString,
        AI_WORKER_TOKEN: cdk.Fn.sub('{{resolve:secretsmanager:${AiWorkerTokenSecretArn}:SecretString}}', { AiWorkerTokenSecretArn: aiWorkerTokenSecretArn.valueAsString }),
        SESSION_SECRET: cdk.Fn.sub('{{resolve:secretsmanager:${SessionSecretArn}:SecretString}}', { SessionSecretArn: sessionSecretArn.valueAsString }),
        APP_ORIGIN: appOrigin.valueAsString,
        COGNITO_ISSUER: cdk.Fn.join('', ['https://cognito-idp.', cdk.Aws.REGION, '.', cdk.Aws.URL_SUFFIX, '/', userPool.userPoolId]),
        COGNITO_CLIENT_ID: userPoolClient.userPoolClientId,
        COGNITO_DOMAIN: cdk.Fn.join('', ['https://', cognitoDomainPrefix.valueAsString, '.auth.', cdk.Aws.REGION, '.amazoncognito.com']),
      } },
    });

    const integration = new apigwv2.CfnIntegration(this, 'ApiIntegration', {
      apiId: api.ref,
      integrationType: 'AWS_PROXY',
      integrationUri: cdk.Fn.join('', ['arn:', cdk.Aws.PARTITION, ':apigateway:', cdk.Aws.REGION, ':lambda:path/2015-03-31/functions/', apiFunction.attrArn, '/invocations']),
      payloadFormatVersion: '2.0',
    });
    const authorizer = new apigwv2.CfnAuthorizer(this, 'JwtAuthorizer', {
      apiId: api.ref,
      authorizerType: 'JWT',
      identitySource: ['$request.header.Authorization'],
      jwtConfiguration: { audience: [userPoolClient.userPoolClientId], issuer: cdk.Fn.join('', ['https://cognito-idp.', cdk.Aws.REGION, '.', cdk.Aws.URL_SUFFIX, '/', userPool.userPoolId]) },
      name: 'cognito-jwt',
    });
    new apigwv2.CfnRoute(this, 'ProtectedRoute', { apiId: api.ref, routeKey: '$default', target: cdk.Fn.join('', ['integrations/', integration.ref]), authorizationType: 'JWT', authorizerId: authorizer.ref });
    new apigwv2.CfnRoute(this, 'HealthRoute', { apiId: api.ref, routeKey: 'GET /healthz', target: cdk.Fn.join('', ['integrations/', integration.ref]) });
    for (const [id, routeKey] of [['LoginRoute', 'GET /auth/login'], ['CallbackRoute', 'GET /auth/callback'], ['LogoutRoute', 'POST /auth/logout']] as const) {
      new apigwv2.CfnRoute(this, id, { apiId: api.ref, routeKey, target: cdk.Fn.join('', ['integrations/', integration.ref]) });
    }
    new apigwv2.CfnRoute(this, 'ApplicationRoute', { apiId: api.ref, routeKey: 'ANY /api/v1/{proxy+}', target: cdk.Fn.join('', ['integrations/', integration.ref]) });
    new lambda.CfnPermission(this, 'ApiGatewayInvokePermission', { action: 'lambda:InvokeFunction', functionName: apiFunction.ref, principal: 'apigateway.amazonaws.com', sourceArn: cdk.Fn.join('', ['arn:', cdk.Aws.PARTITION, ':execute-api:', cdk.Aws.REGION, ':', cdk.Aws.ACCOUNT_ID, ':', api.ref, '/*']) });

    new logs.CfnLogGroup(this, 'ApiLogGroup', { logGroupName: cdk.Fn.join('', ['/aws/lambda/', apiFunction.ref]), retentionInDays: 30 });
    const apiAccessLogGroup = new logs.CfnLogGroup(this, 'ApiAccessLogGroup', { retentionInDays: 30 });
    new apigwv2.CfnStage(this, 'HttpApiDefaultStage', {
      apiId: api.ref,
      stageName: '$default',
      autoDeploy: true,
      accessLogSettings: { destinationArn: apiAccessLogGroup.attrArn, format: '{"requestId":"$context.requestId","routeKey":"$context.routeKey","status":"$context.status","responseLength":"$context.responseLength","integrationError":"$context.integrationErrorMessage"}' },
    });
    new cdk.CfnOutput(this, 'FrontendBucketName', { value: frontendBucket.bucketName });
    new cdk.CfnOutput(this, 'FrontendDistributionId', { value: distribution.ref });
    new cdk.CfnOutput(this, 'ApiEndpoint', { value: api.attrApiEndpoint });
    new cdk.CfnOutput(this, 'DatabaseEndpoint', { value: database.dbInstanceEndpointAddress });
    new cdk.CfnOutput(this, 'ForecastQueueUrl', { value: forecastQueue.queueUrl });
  }
}
