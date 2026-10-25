import * as cdk from 'aws-cdk-lib';
import * as apigateway from 'aws-cdk-lib/aws-apigatewayv2';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecr from 'aws-cdk-lib/aws-ecr';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as rds from 'aws-cdk-lib/aws-rds';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import * as discovery from 'aws-cdk-lib/aws-servicediscovery';
import { Construct } from 'constructs';

/** New staging resources only. Never deploy this over the legacy StockSense stack. */
export class StagingFoundationStack extends cdk.Stack {
  readonly vpc: ec2.Vpc;
  readonly cluster: ecs.Cluster;
  readonly database: rds.DatabaseInstance;
  readonly api: apigateway.CfnApi;
  readonly distribution: cloudfront.CfnDistribution;
  readonly artifacts: s3.Bucket;
  readonly frontend: s3.Bucket;
  readonly workerRepository: ecr.Repository;
  readonly migrationRepository: ecr.Repository;
  readonly namespace: discovery.PrivateDnsNamespace;
  readonly apiSecurityGroup: ec2.SecurityGroup;
  readonly workerSecurityGroup: ec2.SecurityGroup;
  readonly migrationSecurityGroup: ec2.SecurityGroup;
  readonly workerToken: secretsmanager.Secret;
  readonly sessionSecret: secretsmanager.Secret;
  readonly runtimePassword: secretsmanager.Secret;

  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);
    cdk.Tags.of(this).add('Environment', 'staging');
    cdk.Tags.of(this).add('Application', 'StockSense');
    this.vpc = new ec2.Vpc(this, 'Vpc', {
      maxAzs: 2, natGateways: 1,
      subnetConfiguration: [
        { name: 'public', subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24 },
        { name: 'application', subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS, cidrMask: 24 },
        { name: 'database', subnetType: ec2.SubnetType.PRIVATE_ISOLATED, cidrMask: 24 },
      ],
    });
    this.cluster = new ecs.Cluster(this, 'Cluster', { vpc: this.vpc });
    const securityGroup = (name: string) => new ec2.SecurityGroup(this, name, {
      vpc: this.vpc, allowAllOutbound: false, disableInlineRules: true,
    });
    this.apiSecurityGroup = securityGroup('ApiSecurityGroup');
    this.workerSecurityGroup = securityGroup('WorkerSecurityGroup');
    this.migrationSecurityGroup = securityGroup('MigrationSecurityGroup');
    const databaseSecurityGroup = securityGroup('DatabaseSecurityGroup');
    for (const group of [this.apiSecurityGroup, this.workerSecurityGroup, this.migrationSecurityGroup]) {
      group.addEgressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(443), 'HTTPS through NAT for identity and AWS services');
    }
    for (const group of [this.apiSecurityGroup, this.migrationSecurityGroup]) {
      group.addEgressRule(databaseSecurityGroup, ec2.Port.tcp(5432));
      databaseSecurityGroup.addIngressRule(group, ec2.Port.tcp(5432));
    }
    this.apiSecurityGroup.addEgressRule(this.workerSecurityGroup, ec2.Port.tcp(8090));
    this.workerSecurityGroup.addIngressRule(this.apiSecurityGroup, ec2.Port.tcp(8090), 'Only API may call forecasts');
    this.database = new rds.DatabaseInstance(this, 'Database', {
      engine: rds.DatabaseInstanceEngine.postgres({ version: rds.PostgresEngineVersion.VER_16 }),
      instanceType: ec2.InstanceType.of(ec2.InstanceClass.T4G, ec2.InstanceSize.MICRO),
      databaseName: 'stocksense', credentials: rds.Credentials.fromGeneratedSecret('stocksense_admin'),
      vpc: this.vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
      securityGroups: [databaseSecurityGroup], multiAz: false, publiclyAccessible: false,
      allocatedStorage: 20, storageType: rds.StorageType.GP3, storageEncrypted: true,
      backupRetention: cdk.Duration.days(7), deletionProtection: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      parameterGroup: new rds.ParameterGroup(this, 'DatabaseParameters', {
        engine: rds.DatabaseInstanceEngine.postgres({ version: rds.PostgresEngineVersion.VER_16 }),
        parameters: { 'rds.force_ssl': '1' },
      }),
    });
    this.database.secret!.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
    // Explicit parameters preserve deployed capacity on subsequent updates.
    const databaseClass = new cdk.CfnParameter(this, 'DatabaseInstanceClass', {
      type: 'String', default: 'db.t4g.micro', allowedValues: ['db.t4g.micro', 'db.t4g.small', 'db.m7g.large'],
      description: 'Explicitly approved staging database capacity; scaling can interrupt connections.',
    });
    const databaseStorage = new cdk.CfnParameter(this, 'DatabaseAllocatedStorage', {
      type: 'Number', default: 20, minValue: 20, maxValue: 1024,
      description: 'Approved encrypted gp3 capacity in GiB. Existing RDS storage cannot be reduced.',
    });
    const databaseResource = this.database.node.defaultChild as rds.CfnDBInstance;
    databaseResource.dbInstanceClass = databaseClass.valueAsString;
    databaseResource.allocatedStorage = databaseStorage.valueAsString;
    const secret = (name: string) => new secretsmanager.Secret(this, name, {
      generateSecretString: { passwordLength: 64, excludePunctuation: true },
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    this.workerToken = secret('WorkerToken');
    this.sessionSecret = secret('SessionSecret');
    this.runtimePassword = secret('RuntimePassword');
    const bucket = (name: string) => new s3.Bucket(this, name, {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL, encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true, versioned: true, removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    this.frontend = bucket('Frontend');
    this.artifacts = bucket('Artifacts');
    this.workerRepository = new ecr.Repository(this, 'WorkerRepository', {
      imageScanOnPush: true, imageTagMutability: ecr.TagMutability.IMMUTABLE, removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    this.migrationRepository = new ecr.Repository(this, 'MigrationRepository', {
      imageScanOnPush: true, imageTagMutability: ecr.TagMutability.IMMUTABLE, removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    this.namespace = new discovery.PrivateDnsNamespace(this, 'WorkerNamespace', {
      name: 'staging.stocksense.internal', vpc: this.vpc,
    });
    // Reserve the API origin now so the generated CloudFront URL can be registered
    // in Cognito before the application is deployed. No foundation auth routes.
    this.api = new apigateway.CfnApi(this, 'HttpApi', {
      name: 'stocksense-staging-http-api',
      protocolType: 'HTTP',
    });
    const oac = new cloudfront.CfnOriginAccessControl(this, 'FrontendOac', {
      originAccessControlConfig: { name: `${this.stackName}-frontend`, originAccessControlOriginType: 's3', signingBehavior: 'always', signingProtocol: 'sigv4' },
    });
    const spa = new cloudfront.Function(this, 'SpaRoutes', {
      code: cloudfront.FunctionCode.fromInline('function handler(event) { var request = event.request; var uri = request.uri; if (uri.endsWith("/") || !uri.split("/").pop().includes(".")) { request.uri = "/index.html"; } return request; }'),
    });
    this.distribution = new cloudfront.CfnDistribution(this, 'FrontendDistribution', {
      distributionConfig: {
        enabled: true, defaultRootObject: 'index.html', httpVersion: 'http2and3',
        origins: [
          { id: 'Frontend', domainName: this.frontend.bucketRegionalDomainName, originAccessControlId: oac.attrId, s3OriginConfig: { originAccessIdentity: '' } },
          { id: 'HttpApi', domainName: cdk.Fn.select(2, cdk.Fn.split('/', this.api.attrApiEndpoint)), customOriginConfig: { originProtocolPolicy: 'https-only', originSslProtocols: ['TLSv1.2'] } },
        ],
        defaultCacheBehavior: {
          targetOriginId: 'Frontend', viewerProtocolPolicy: 'redirect-to-https', compress: true,
          allowedMethods: ['GET', 'HEAD', 'OPTIONS'], cachedMethods: ['GET', 'HEAD', 'OPTIONS'],
          minTtl: 0, defaultTtl: 60, maxTtl: 300,
          forwardedValues: { queryString: false, cookies: { forward: 'none' } },
          functionAssociations: [{ eventType: 'viewer-request', functionArn: spa.functionArn }],
        },
        cacheBehaviors: ['/api/*', '/auth/*'].map((pathPattern) => ({
          pathPattern, targetOriginId: 'HttpApi', viewerProtocolPolicy: 'https-only',
          allowedMethods: ['GET', 'HEAD', 'OPTIONS', 'PUT', 'PATCH', 'POST', 'DELETE'], cachedMethods: ['GET', 'HEAD', 'OPTIONS'],
          minTtl: 0, defaultTtl: 0, maxTtl: 0,
          forwardedValues: { queryString: true, cookies: { forward: 'all' }, headers: ['Authorization', 'Origin', 'Content-Type', 'Idempotency-Key', 'X-Organization-ID'] },
        })),
      },
    });
    this.frontend.addToResourcePolicy(new iam.PolicyStatement({
      principals: [new iam.ServicePrincipal('cloudfront.amazonaws.com')], actions: ['s3:GetObject'], resources: [this.frontend.arnForObjects('*')],
      conditions: { StringEquals: { 'AWS:SourceArn': this.formatArn({ service: 'cloudfront', region: '', resource: 'distribution', resourceName: this.distribution.ref }) } },
    }));
    for (const [name, value] of Object.entries({
      FrontendOrigin: cdk.Fn.join('', ['https://', this.distribution.attrDomainName]), FrontendBucketName: this.frontend.bucketName,
      FrontendDistributionId: this.distribution.ref, ApiEndpoint: this.api.attrApiEndpoint, ArtifactsBucketName: this.artifacts.bucketName,
      DatabaseEndpoint: this.database.dbInstanceEndpointAddress, DatabaseOwnerSecretArn: this.database.secret!.secretArn,
      RuntimePasswordSecretArn: this.runtimePassword.secretArn, WorkerTokenSecretArn: this.workerToken.secretArn,
      WorkerRepositoryUri: this.workerRepository.repositoryUri, MigrationRepositoryUri: this.migrationRepository.repositoryUri,
    })) new cdk.CfnOutput(this, name, { value });
  }
}
