#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { StockSenseStack } from '../lib/stocksense-stack.js';

const app = new cdk.App();
new StockSenseStack(app, 'StockSense');
