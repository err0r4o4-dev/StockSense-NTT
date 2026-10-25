import * as cdk from 'aws-cdk-lib';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as scheduler from 'aws-cdk-lib/aws-scheduler';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import { Construct } from 'constructs';

/** Independent add-on: preserves the deployed API, worker, schema and auth. */
export class StagingForecastStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);
    cdk.Tags.of(this).add('Application', 'StockSense');
    cdk.Tags.of(this).add('Environment', 'staging');
    const parameter = (name: string, description: string, extra: Partial<cdk.CfnParameterProps> = {}) =>
      new cdk.CfnParameter(this, name, { type: 'String', minLength: 1, description, ...extra }).valueAsString;
    const artifactBucket = parameter('ArtifactsBucketName', 'Existing private staging artifact bucket.');
    const artifactKey = parameter('ForecastArtifactKey', 'Reviewed arm64 zip containing daily forecast mode.');
    const artifactVersion = parameter('ForecastArtifactVersion', 'Immutable zip object version.');
    const databaseArn = parameter('DatabaseUrlSecretArn', 'Restricted stocksense_runtime verified-TLS URL secret.', { noEcho: true });
    const tokenArn = parameter('WorkerTokenSecretArn', 'Existing worker credential secret ARN.', { noEcho: true });
    const subnets = new cdk.CfnParameter(this, 'ApplicationSubnetIds', { type: 'CommaDelimitedList', description: 'Existing private application subnets.' });
    const securityGroup = parameter('ApiSecurityGroupId', 'Existing API security group permitting private DB/worker access.');
    const alertsArn = parameter('OperationalAlertsTopicArn', 'Existing CloudWatch alarm topic.');
    const enabled = parameter('DailyForecastEnabled', 'Enable only after private read-only preflight.', { default: 'false', allowedValues: ['false', 'true'] });
    const active = new cdk.CfnCondition(this, 'DailyForecastActive', { expression: cdk.Fn.conditionEquals(enabled, 'true') });
    const failures = new sqs.Queue(this, 'ForecastFailures', {
      encryption: sqs.QueueEncryption.SQS_MANAGED, enforceSSL: true, retentionPeriod: cdk.Duration.days(14), removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    const executionRole = new iam.Role(this, 'ForecastRole', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
      managedPolicies: [iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaVPCAccessExecutionRole')],
    });
    failures.grantSendMessages(executionRole);
    const secret = (arn: string) => cdk.Fn.sub('{{resolve:secretsmanager:${SecretArn}:SecretString}}', { SecretArn: arn });
    const job = new lambda.CfnFunction(this, 'ForecastFunction', {
      role: executionRole.roleArn, runtime: 'provided.al2023', architectures: ['arm64'], handler: 'bootstrap',
      memorySize: 512, timeout: 900, reservedConcurrentExecutions: 1,
      code: { s3Bucket: artifactBucket, s3Key: artifactKey, s3ObjectVersion: artifactVersion },
      vpcConfig: { securityGroupIds: [securityGroup], subnetIds: subnets.valueAsList },
      environment: { variables: { STOCKSENSE_LAMBDA_MODE: 'daily-forecast', DATABASE_URL: secret(databaseArn),
        AI_WORKER_TOKEN: secret(tokenArn), AI_WORKER_URL: 'http://forecast.staging.stocksense.internal:8090' } },
    });
    new logs.LogGroup(this, 'ForecastLogs', { logGroupName: cdk.Fn.join('', ['/aws/lambda/', job.ref]), retention: logs.RetentionDays.TWO_WEEKS, removalPolicy: cdk.RemovalPolicy.RETAIN });
    new lambda.CfnEventInvokeConfig(this, 'ForecastRetry', { functionName: job.ref, qualifier: '$LATEST', maximumEventAgeInSeconds: 3600, maximumRetryAttempts: 2,
      destinationConfig: { onFailure: { destination: failures.queueArn } } });
    const group = new scheduler.CfnScheduleGroup(this, 'ForecastScheduleGroup');
    const schedulerRole = new iam.Role(this, 'ForecastSchedulerRole', {
      assumedBy: new iam.ServicePrincipal('scheduler.amazonaws.com', { conditions: {
        StringEquals: { 'aws:SourceAccount': this.account }, ArnEquals: { 'aws:SourceArn': group.attrArn },
      } }),
    });
    schedulerRole.addToPolicy(new iam.PolicyStatement({ actions: ['lambda:InvokeFunction'], resources: [job.attrArn] }));
    failures.grantSendMessages(schedulerRole);
    const schedule = new scheduler.CfnSchedule(this, 'ForecastSchedule', {
      groupName: group.ref, flexibleTimeWindow: { mode: 'OFF' }, scheduleExpression: 'cron(15 7 * * ? *)', scheduleExpressionTimezone: 'Asia/Bangkok',
      state: cdk.Fn.conditionIf(active.logicalId, 'ENABLED', 'DISABLED').toString(),
      target: { arn: job.attrArn, roleArn: schedulerRole.roleArn, input: '{"type":"forecast.refresh","scheduled_at":"<aws.scheduler.scheduled-time>"}',
        retryPolicy: { maximumEventAgeInSeconds: 3600, maximumRetryAttempts: 2 }, deadLetterConfig: { arn: failures.queueArn } },
    });
    const alarms = [
      new cloudwatch.Alarm(this, 'ForecastErrors', { metric: new cloudwatch.Metric({ namespace: 'AWS/Lambda', metricName: 'Errors', dimensionsMap: { FunctionName: job.ref }, statistic: 'Sum', period: cdk.Duration.minutes(5) }), threshold: 1, evaluationPeriods: 1, treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING }),
      new cloudwatch.Alarm(this, 'ForecastDeliveryErrors', { metric: new cloudwatch.Metric({ namespace: 'AWS/Scheduler', metricName: 'TargetErrorCount', dimensionsMap: { ScheduleGroup: group.ref }, statistic: 'Sum', period: cdk.Duration.minutes(5) }), threshold: 1, evaluationPeriods: 1, treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING }),
      new cloudwatch.Alarm(this, 'ForecastFailureBacklog', { metric: failures.metricApproximateNumberOfMessagesVisible({ period: cdk.Duration.minutes(5) }), threshold: 1, evaluationPeriods: 1, treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING }),
    ];
    for (const alarm of alarms) (alarm.node.defaultChild as cloudwatch.CfnAlarm).alarmActions = [alertsArn];
    new cdk.CfnOutput(this, 'ForecastFunctionName', { value: job.ref });
    new cdk.CfnOutput(this, 'ForecastScheduleName', { value: schedule.ref });
    new cdk.CfnOutput(this, 'ForecastScheduleGroupName', { value: group.ref });
    new cdk.CfnOutput(this, 'ForecastFailureQueueUrl', { value: failures.queueUrl });
  }
}
