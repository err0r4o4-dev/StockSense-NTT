import { App } from 'aws-cdk-lib';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { StagingForecastStack } from '../lib/staging-forecast-stack.js';

describe('private daily forecast deployment', () => {
  const template = Template.fromStack(new StagingForecastStack(new App(), 'DailyForecast'));
  it('uses a dedicated bounded Lambda without modifying the HTTP API or database', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      Runtime: 'provided.al2023', Architectures: ['arm64'], Timeout: 900, ReservedConcurrentExecutions: 1,
      Environment: { Variables: Match.objectLike({ STOCKSENSE_LAMBDA_MODE: 'daily-forecast', DATABASE_URL: Match.anyValue(), AI_WORKER_TOKEN: Match.anyValue(), SESSION_SECRET: Match.absent() }) },
      VpcConfig: { SecurityGroupIds: Match.anyValue(), SubnetIds: Match.anyValue() },
    });
    for (const type of ['AWS::ApiGatewayV2::Route', 'AWS::RDS::DBInstance', 'AWS::EC2::SecurityGroupIngress', 'AWS::Lambda::Url']) template.resourceCountIs(type, 0);
  });
  it('schedules after UTC rollover, bounds retries and keeps both delivery and runtime failures', () => {
    template.hasParameter('DailyForecastEnabled', { Default: 'false' });
    template.hasResourceProperties('AWS::Scheduler::Schedule', {
      ScheduleExpression: 'cron(15 7 * * ? *)', ScheduleExpressionTimezone: 'Asia/Bangkok',
      State: { 'Fn::If': ['DailyForecastActive', 'ENABLED', 'DISABLED'] },
      Target: Match.objectLike({ Input: '{"type":"forecast.refresh","scheduled_at":"<aws.scheduler.scheduled-time>"}', RetryPolicy: { MaximumEventAgeInSeconds: 3600, MaximumRetryAttempts: 2 }, DeadLetterConfig: Match.anyValue() }),
    });
    template.hasResourceProperties('AWS::Lambda::EventInvokeConfig', { MaximumEventAgeInSeconds: 3600, MaximumRetryAttempts: 2, DestinationConfig: { OnFailure: { Destination: Match.anyValue() } } });
    template.hasResourceProperties('AWS::SQS::Queue', { SqsManagedSseEnabled: true, MessageRetentionPeriod: 1209600 });
    template.resourceCountIs('AWS::CloudWatch::Alarm', 3);
  });
  it('limits Scheduler trust and invocation to this private job', () => {
    const roles = Object.values(template.findResources('AWS::IAM::Role')) as any[];
    const scheduler = roles.find((r) => JSON.stringify(r).includes('scheduler.amazonaws.com'));
    expect(scheduler.Properties.AssumeRolePolicyDocument.Statement[0].Condition).toEqual({
      StringEquals: { 'aws:SourceAccount': { Ref: 'AWS::AccountId' } },
      ArnEquals: { 'aws:SourceArn': { 'Fn::GetAtt': ['ForecastScheduleGroup', 'Arn'] } },
    });
    template.hasResourceProperties('AWS::IAM::Policy', { PolicyDocument: { Statement: Match.arrayWith([Match.objectLike({ Action: 'lambda:InvokeFunction', Resource: Match.not('*') })]) } });
    template.hasResourceProperties('AWS::Logs::LogGroup', { RetentionInDays: 14 });
  });
});
