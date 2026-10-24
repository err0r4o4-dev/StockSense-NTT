import * as cdk from 'aws-cdk-lib';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';
import { StagingFoundationStack } from './staging-foundation-stack.js';

interface StagingBootstrapProps extends cdk.StackProps { foundation: StagingFoundationStack }

/** Inert task definition: deploy and run explicitly before the application. */
export class StagingBootstrapStack extends cdk.Stack {
  constructor(scope: Construct, id: string, { foundation, ...props }: StagingBootstrapProps) {
    super(scope, id, props);
    cdk.Tags.of(this).add('Environment', 'staging');
    cdk.Tags.of(this).add('Application', 'StockSense');
    const ownerArn = new cdk.CfnParameter(this, 'MigrationDatabaseUrlSecretArn', {
      description: 'Complete verified-TLS owner DATABASE_URL. Never inject into the API or worker.', type: 'String', noEcho: true,
      allowedPattern: '^arn:[^:]+:secretsmanager:[^:]+:[0-9]{12}:secret:.+$',
    });
    const digest = new cdk.CfnParameter(this, 'MigrationImageDigest', {
      description: 'Reviewed Linux x86_64 migration image digest in foundation repository.', type: 'String', allowedPattern: '^sha256:[a-f0-9]{64}$',
    });
    const task = new ecs.FargateTaskDefinition(this, 'MigrationTask', {
      cpu: 512, memoryLimitMiB: 1024,
      runtimePlatform: { cpuArchitecture: ecs.CpuArchitecture.X86_64, operatingSystemFamily: ecs.OperatingSystemFamily.LINUX },
    });
    task.addContainer('migrate', {
      // A CfnParameter is unresolved during synth; fromEcrRepository treats it
      // as a tag. Specify the digest separator explicitly and retain pull IAM.
      containerName: 'migrate', image: ecs.ContainerImage.fromRegistry(`${foundation.migrationRepository.repositoryUri}@${digest.valueAsString}`),
      secrets: {
        DATABASE_URL: ecs.Secret.fromSecretsManager(secretsmanager.Secret.fromSecretCompleteArn(this, 'OwnerUrl', ownerArn.valueAsString)),
        POSTGRES_RUNTIME_PASSWORD: ecs.Secret.fromSecretsManager(foundation.runtimePassword),
      },
      logging: ecs.LogDrivers.awsLogs({ streamPrefix: 'migration', logGroup: new logs.LogGroup(this, 'MigrationLogs', {
        retention: logs.RetentionDays.TWO_WEEKS, removalPolicy: cdk.RemovalPolicy.RETAIN,
      }) }),
    });
    foundation.migrationRepository.grantPull(task.obtainExecutionRole());
    for (const [name, value] of Object.entries({
      ClusterName: foundation.cluster.clusterName, MigrationTaskDefinitionArn: task.taskDefinitionArn,
      MigrationSecurityGroupId: foundation.migrationSecurityGroup.securityGroupId,
      ApplicationSubnetIds: foundation.vpc.privateSubnets.map((subnet) => subnet.subnetId).join(','),
    })) new cdk.CfnOutput(this, name, { value });
  }
}
