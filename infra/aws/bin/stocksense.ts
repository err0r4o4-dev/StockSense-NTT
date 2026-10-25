#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { StockSenseStack } from '../lib/stocksense-stack.js';
import { StagingFoundationStack } from '../lib/staging-foundation-stack.js';
import { StagingApplicationStack } from '../lib/staging-application-stack.js';
import { StagingBootstrapStack } from '../lib/staging-bootstrap-stack.js';
import { StagingWebDeliveryStack } from '../lib/staging-web-delivery-stack.js';
import { StagingBackendDeliveryStack } from '../lib/staging-backend-delivery-stack.js';
import { StagingForecastStack } from '../lib/staging-forecast-stack.js';

const app = new cdk.App();
const deployment = app.node.tryGetContext('deployment');
if (deployment === 'staging') {
  // Explicit producer-protecting references for these new stacks. Keep the
  // legacy profile untouched and never migrate deployed references implicitly.
  app.node.setContext('@aws-cdk/core:defaultCrossStackReferences', 'strong');
  const foundation = new StagingFoundationStack(app, 'StockSenseStagingFoundation');
  new StagingBootstrapStack(app, 'StockSenseStagingBootstrap', { foundation });
  new StagingApplicationStack(app, 'StockSenseStagingApplication', { foundation });
} else if (deployment === 'staging-forecast') {
  new StagingForecastStack(app, 'StockSenseStagingForecast');
} else if (deployment === 'staging-web-delivery') {
  // Independent IAM-only stack: no references to, or updates of, running stacks.
  new StagingWebDeliveryStack(app, 'StockSenseStagingWebDelivery', {
    existingProviderArn: app.node.tryGetContext('githubOidcProviderArn'),
  });
} else if (deployment === 'staging-backend-delivery') {
  new StagingBackendDeliveryStack(app, 'StockSenseStagingBackendDelivery');
} else if (deployment === undefined) {
  new StockSenseStack(app, 'StockSense');
} else {
  throw new Error('Unknown deployment profile; use staging, staging-web-delivery, staging-backend-delivery, or omit it for the legacy stack.');
}
