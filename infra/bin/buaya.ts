#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { BuayaStack } from '../lib/buaya-stack';

const app = new cdk.App();

new BuayaStack(app, 'BuayaStack', {
  env: {
    // Account follows whatever profile/creds are active at deploy (set AWS_PROFILE=buaya).
    account: process.env.CDK_DEFAULT_ACCOUNT,
    // Temp account region is us-west-2 (per the hackathon creds); also the best Bedrock region
    // (all Claude models + Nova Sonic + S3 Vectors + AgentCore in-region).
    region: 'us-west-2',
  },
  description: 'Relevnt core stack: live Copilot WebSocket + async transcribe/analyze pipeline + knowledgebase API',
});
