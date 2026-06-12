import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3n from 'aws-cdk-lib/aws-s3-notifications';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import { WebSocketApi, WebSocketStage, HttpApi, HttpMethod, CorsHttpMethod } from 'aws-cdk-lib/aws-apigatewayv2';
import { WebSocketLambdaIntegration, HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';

/**
 * BUAYA core-first stack.
 *
 * What deploys today (all stable aws-cdk-lib constructs):
 *   - HTTP + WebSocket APIs -> the app surface + the live Copilot (bind + per-tick suggestions)
 *   - DynamoDB       -> events (the shared knowledgebase), users, prep sessions, WS connections
 *   - Lambdas        -> one per capability (real logic in lambda/*.js)
 *   - Secrets        -> Exa key (live); Stripe key reserved for a future lie-tax beat
 *   - IAM            -> bedrock:Invoke* on the agent roles
 *
 * Async path: recording -> S3 -> Transcribe -> Analyze -> embed into the knowledgebase.
 */
export class BuayaStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // --- Secrets (created empty; set the values once with `aws secretsmanager put-secret-value`) ---
    const exaSecret = new secretsmanager.Secret(this, 'ExaApiKey', { secretName: 'buaya/exa-api-key' });
    // Vercel AI Gateway key for /ask generation. Value set out of band with `aws secretsmanager
    // put-secret-value --secret-id buaya/ai-gateway-key`, so the key never lives in source or env.
    const aiGatewaySecret = new secretsmanager.Secret(this, 'AiGatewayKey', { secretName: 'buaya/ai-gateway-key' });
    // Stripe is reserved (a future "lie-tax" beat). Secret is created so it can be wired later without a redeploy churn.
    new secretsmanager.Secret(this, 'StripeApiKey', { secretName: 'buaya/stripe-api-key' });

    // --- Connections table: WebSocket connectionId -> userId (for realtime push) ---
    const connections = new dynamodb.Table(this, 'Connections', {
      partitionKey: { name: 'connectionId', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY, // hackathon: tear down cleanly
    });

    // Bedrock invoke permissions for the agents that call Claude.
    const bedrockInvoke = new iam.PolicyStatement({
      actions: [
        'bedrock:InvokeModel',
        'bedrock:InvokeModelWithResponseStream',
        'bedrock:Converse',
        'bedrock:ConverseStream',
      ],
      resources: ['*'], // narrow to specific model ARNs once chosen
    });

    // --- Bedrock model routing (demo-safe for tomorrow) ---
    // Claude 4.6 is frontier but its Marketplace subscription is intermittently DENIED in this
    // sandbox, so it is kept OUT of the hot path (Claude-primary would add ~10s of retry latency
    // when its window is shut). Converse is model-agnostic; every handler also falls back to Nova
    // Lite. Flip a MODEL_ID back to 'us.anthropic.claude-opus-4-6-v1' post-demo for max quality.
    const M_MAVERICK = 'us.meta.llama4-maverick-17b-instruct-v1:0'; // chat / synthesis / rewriting (fast, huge context)
    const M_NOVAPRO = 'us.amazon.nova-pro-v1:0';                    // structured output / RAG / agents (consistent)
    const M_NOVALITE = 'us.amazon.nova-lite-v1:0';                  // always-on fallback

    // Plain JS handlers shipped as a directory asset (no bundling). The AWS SDK v3 is
    // already in the Node 20 runtime, so the handlers need zero dependencies bundled.
    const lambdaDir = path.join(__dirname, '..', 'lambda');
    const makeFn = (
      name: string,
      file: string,
      env: Record<string, string> = {},
      opts: { timeout?: cdk.Duration; memorySize?: number } = {},
    ) =>
      new lambda.Function(this, name, {
        runtime: lambda.Runtime.NODEJS_20_X,
        code: lambda.Code.fromAsset(lambdaDir),
        handler: `${file}.handler`,
        timeout: opts.timeout ?? cdk.Duration.seconds(30),
        memorySize: opts.memorySize ?? 256,
        environment: env,
      });

    // Scout: Exa-powered person discovery + disambiguation (invoked by prep.js, no HTTP route).
    const scoutFn = makeFn('ScoutFn', 'scout', { EXA_SECRET_ARN: exaSecret.secretArn });
    exaSecret.grantRead(scoutFn);

    // --- Connection lifecycle Lambdas ---
    const connectFn = makeFn('ConnectFn', 'ws-connect', { TABLE_NAME: connections.tableName });
    const disconnectFn = makeFn('DisconnectFn', 'ws-disconnect', { TABLE_NAME: connections.tableName });
    connections.grantWriteData(connectFn);
    connections.grantWriteData(disconnectFn);

    // --- WebSocket API ---
    const wsApi = new WebSocketApi(this, 'BuayaWs', {
      connectRouteOptions: { integration: new WebSocketLambdaIntegration('ConnectInt', connectFn) },
      disconnectRouteOptions: { integration: new WebSocketLambdaIntegration('DisconnectInt', disconnectFn) },
    });
    const stage = new WebSocketStage(this, 'BuayaWsStage', {
      webSocketApi: wsApi,
      stageName: 'prod',
      autoDeploy: true,
    });


    // --- Per-user profiles + event timeline (the blackboard), exposed via an HTTP API ---
    const usersTable = new dynamodb.Table(this, 'BuayaUsers', {
      partitionKey: { name: 'userId', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });
    const eventsTable = new dynamodb.Table(this, 'BuayaEvents', {
      partitionKey: { name: 'userId', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'ts', type: dynamodb.AttributeType.NUMBER },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    const createUserFn = makeFn('CreateUserFn', 'create-user', { USERS_TABLE: usersTable.tableName });
    const putEventFn = makeFn('PutEventFn', 'put-event', { EVENTS_TABLE: eventsTable.tableName });
    const listEventsFn = makeFn('ListEventsFn', 'list-events', { EVENTS_TABLE: eventsTable.tableName });
    usersTable.grantWriteData(createUserFn);
    eventsTable.grantWriteData(putEventFn);
    eventsTable.grantReadData(listEventsFn);

    const mePutFn = makeFn('MePutFn', 'me-put', { USERS_TABLE: usersTable.tableName });
    usersTable.grantWriteData(mePutFn);
    // me-put needs read access too (to return the updated item via GetCommand)
    usersTable.grantReadData(mePutFn);

    const meGetFn = makeFn('MeGetFn', 'me-get', { USERS_TABLE: usersTable.tableName });
    usersTable.grantReadData(meGetFn);

    // --- PrepSession table: persists Scout dossier + Briefer output per session ---
    const prepTable = new dynamodb.Table(this, 'BuayaPrep', {
      partitionKey: { name: 'id', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // Prep orchestration Lambda: Scout + Briefer in one cold start (no Lambda chaining).
    const prepFn = makeFn('PrepFn', 'prep', {
      PREP_TABLE: prepTable.tableName,
      USERS_TABLE: usersTable.tableName,
      EXA_SECRET_ARN: exaSecret.secretArn,
      // Lean: Nova Pro for the structured brief (Opus was ~20x the price; fallback chain keeps quality).
      MODEL_ID: M_NOVAPRO,
    }, { timeout: cdk.Duration.seconds(60) });
    prepTable.grantReadWriteData(prepFn);
    usersTable.grantReadData(prepFn);
    exaSecret.grantRead(prepFn);
    prepFn.addToRolePolicy(bedrockInvoke);

    // Follow-up agent: transcript + intent + Exa dossier -> a drafted email + citations.
    const followUpFn = makeFn('FollowUpFn', 'follow-up', {
      PREP_TABLE: prepTable.tableName,
      EXA_SECRET_ARN: exaSecret.secretArn,
      // Lean: Nova Pro writes a fine email at ~1/20th Opus cost; volume is low so quality stays the bar.
      MODEL_ID: M_NOVAPRO,
    }, { timeout: cdk.Duration.seconds(60) });
    prepTable.grantReadData(followUpFn);
    exaSecret.grantRead(followUpFn);
    followUpFn.addToRolePolicy(bedrockInvoke);

    // --- Live Copilot (Chunk 4): WS `bind` + `copilot` tick over the existing WebSocket ---
    // bind: associate this connection with a prep session (sets sessionId on the Connections row).
    const wsBindFn = makeFn('WsBindFn', 'ws-bind', { TABLE_NAME: connections.tableName });
    connections.grantWriteData(wsBindFn);

    // copilot: per-tick loop -> Claude auto-checks the checklist + emits direction-reactive nudges.
    const copilotFn = makeFn('CopilotFn', 'copilot', {
      PREP_TABLE: prepTable.tableName,
      TABLE_NAME: connections.tableName,
      // Lean: ticks are the highest-frequency LLM path in the app; Nova Lite keeps them near-free.
      MODEL_ID: M_NOVALITE,
    }, { timeout: cdk.Duration.seconds(45) });
    copilotFn.addToRolePolicy(bedrockInvoke);
    prepTable.grantReadData(copilotFn);
    connections.grantReadData(copilotFn);

    wsApi.addRoute('bind', { integration: new WebSocketLambdaIntegration('BindInt', wsBindFn) });
    wsApi.addRoute('copilot', { integration: new WebSocketLambdaIntegration('CopilotInt', copilotFn) });

    // The Copilot pushes ticks straight back over the WebSocket via the management endpoint.
    copilotFn.addEnvironment(
      'CALLBACK_URL',
      `https://${wsApi.apiId}.execute-api.${this.region}.amazonaws.com/${stage.stageName}`,
    );
    wsApi.grantManageConnections(copilotFn);

    const httpApi = new HttpApi(this, 'BuayaHttp', {
      corsPreflight: {
        allowOrigins: ['*'],
        allowMethods: [CorsHttpMethod.GET, CorsHttpMethod.POST, CorsHttpMethod.OPTIONS, CorsHttpMethod.PUT, CorsHttpMethod.PATCH],
        allowHeaders: ['content-type'],
      },
    });
    httpApi.addRoutes({ path: '/users', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('CreateUserInt', createUserFn) });
    httpApi.addRoutes({ path: '/events', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('PutEventInt', putEventFn) });
    httpApi.addRoutes({ path: '/users/{userId}/events', methods: [HttpMethod.GET], integration: new HttpLambdaIntegration('ListEventsInt', listEventsFn) });
    httpApi.addRoutes({ path: '/me', methods: [HttpMethod.PUT], integration: new HttpLambdaIntegration('MePutInt', mePutFn) });
    httpApi.addRoutes({ path: '/me', methods: [HttpMethod.GET], integration: new HttpLambdaIntegration('MeGetInt', meGetFn) });

    // Full single row (text + analysis + speakers) for the click-into-transcript view.
    const getEventFn = makeFn('GetEventFn', 'get-event', { EVENTS_TABLE: eventsTable.tableName });
    eventsTable.grantReadData(getEventFn);
    httpApi.addRoutes({ path: '/event', methods: [HttpMethod.GET], integration: new HttpLambdaIntegration('GetEventInt', getEventFn) });

    // Shared, searchable knowledgebase across all users.
    const searchEventsFn = makeFn('SearchEventsFn', 'search-events', { EVENTS_TABLE: eventsTable.tableName });
    eventsTable.grantReadData(searchEventsFn);
    httpApi.addRoutes({ path: '/search', methods: [HttpMethod.GET], integration: new HttpLambdaIntegration('SearchInt', searchEventsFn) });

    // Semantic search (the meaning-based counterpart to keyword /search). Titan v2 embeds the
    // query, then an in-Lambda cosine scan over the stored row vectors returns kNN. Tonight path
    // is the cosine scan; S3 Vectors (managed kNN index) is the roadmap upgrade, not built tonight.
    const semanticFn = makeFn('SemanticFn', 'semantic-search', {
      EVENTS_TABLE: eventsTable.tableName,
      EMBED_MODEL_ID: 'amazon.titan-embed-text-v2:0',
    }, { timeout: cdk.Duration.seconds(30), memorySize: 512 });
    semanticFn.addToRolePolicy(bedrockInvoke);
    eventsTable.grantReadData(semanticFn);
    httpApi.addRoutes({ path: '/semantic', methods: [HttpMethod.GET], integration: new HttpLambdaIntegration('SemanticInt', semanticFn) });

    // RAG "ask your conversations": embed the question, retrieve top-k, generate a grounded, cited
    // answer. Generation is routed through Vercel AI Gateway (a single provider-agnostic endpoint with
    // built-in failover + spend observability) when the Gateway key is present; if the key is absent or
    // the Gateway call fails, generation falls back to Amazon Bedrock (Nova Pro, then Nova Lite), so the
    // answer never hard-fails. Titan v2 handles the embeddings. The grounding gate lives inside ask.js
    // (drops uncited claims). The Gateway key is read at runtime from Secrets Manager via
    // AI_GATEWAY_SECRET_ARN (never a plaintext env var or in source); AI_GATEWAY_MODEL is the
    // provider/model id the Gateway routes to.
    const askFn = makeFn('AskFn', 'ask', {
      EVENTS_TABLE: eventsTable.tableName,
      EMBED_MODEL_ID: 'amazon.titan-embed-text-v2:0',
      MODEL_ID: 'us.amazon.nova-pro-v1:0',
      FALLBACK_MODEL_ID: 'us.amazon.nova-lite-v1:0',
      AI_GATEWAY_SECRET_ARN: aiGatewaySecret.secretArn,
      AI_GATEWAY_MODEL: process.env.AI_GATEWAY_MODEL || 'anthropic/claude-haiku-4.5',
    }, { timeout: cdk.Duration.seconds(60), memorySize: 512 });
    askFn.addToRolePolicy(bedrockInvoke);
    eventsTable.grantReadData(askFn);
    aiGatewaySecret.grantRead(askFn);
    httpApi.addRoutes({ path: '/ask', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('AskInt', askFn) });

    // Conversation prep: Scout + Brief + editable checklist, all in one Lambda.
    httpApi.addRoutes({ path: '/prep', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('PrepInt', prepFn) });
    httpApi.addRoutes({ path: '/prep/{id}/resolve-person', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('PrepResolveInt', prepFn) });
    httpApi.addRoutes({ path: '/prep/{id}/checklist', methods: [HttpMethod.PATCH], integration: new HttpLambdaIntegration('PrepChecklistInt', prepFn) });

    // Follow-up draft: warm researched email after a conversation.
    httpApi.addRoutes({ path: '/follow-up', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('FollowUpInt', followUpFn) });

    // Cleanup agent: Claude on Bedrock turns a noisy conference transcript into a clean one.
    const cleanFn = makeFn('CleanFn', 'clean-transcript', {
      EVENTS_TABLE: eventsTable.tableName,
      MODEL_ID: M_MAVERICK, // transcript rewriting = synthesis
      FALLBACK_MODEL_ID: M_NOVALITE,
    }, { timeout: cdk.Duration.seconds(90) });
    cleanFn.addToRolePolicy(bedrockInvoke);
    eventsTable.grantWriteData(cleanFn);
    httpApi.addRoutes({ path: '/clean', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('CleanInt', cleanFn) });

    // Browse all recordings (optional author filter) + toggle a recording in/out of the common KB.
    const browseFn = makeFn('BrowseFn', 'browse-events', { EVENTS_TABLE: eventsTable.tableName });
    eventsTable.grantReadData(browseFn);
    httpApi.addRoutes({ path: '/browse', methods: [HttpMethod.GET], integration: new HttpLambdaIntegration('BrowseInt', browseFn) });

    const shareFn = makeFn('ShareFn', 'set-share', { EVENTS_TABLE: eventsTable.tableName });
    eventsTable.grantWriteData(shareFn);
    httpApi.addRoutes({ path: '/share', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('ShareInt', shareFn) });

    // One-shot maintenance: backfill analysis.summary for older transcript rows that never went
    // through the async pass. Invoked manually (aws lambda invoke). Bedrock runs here because the
    // participant CLI role is denied Bedrock; the Lambda role carries the bedrockInvoke grant.
    const summarizeBackfillFn = makeFn('SummarizeBackfillFn', 'summarize-backfill', {
      EVENTS_TABLE: eventsTable.tableName,
      MODEL_ID: M_NOVAPRO, // summary/topics/diarize/names = structured JSON
      FALLBACK_MODEL_ID: M_NOVALITE,
    }, { timeout: cdk.Duration.minutes(5) });
    summarizeBackfillFn.addToRolePolicy(bedrockInvoke);
    eventsTable.grantReadWriteData(summarizeBackfillFn);
    new cdk.CfnOutput(this, 'SummarizeBackfillFnName', { value: summarizeBackfillFn.functionName });

    // --- Recordings + async re-transcription/analysis (upgrade the live transcript in place) ---
    // The browser uploads the raw WAV to recordings/{userId}/{sessionTs}.wav. An ObjectCreated
    // event kicks a Transcribe BATCH job (more accurate than the live stream, with speaker
    // labels). On COMPLETED, AnalyzeFn cleans + analyzes (enrichment + Exa people search) and
    // upserts the SAME BuayaEvents row (userId, sessionTs): text -> batch transcript, liveText
    // preserved, analysis attached, status="analyzed". sessionTs is the join key end to end.
    const recordings = new s3.Bucket(this, 'Recordings', {
      removalPolicy: cdk.RemovalPolicy.DESTROY, // hackathon: tear down cleanly
      autoDeleteObjects: true,
      cors: [
        {
          // The wall/phone PUTs the WAV directly with the temp creds it already holds.
          allowedMethods: [s3.HttpMethods.PUT, s3.HttpMethods.GET, s3.HttpMethods.HEAD],
          allowedOrigins: ['*'],
          allowedHeaders: ['*'],
          exposedHeaders: ['ETag'],
        },
      ],
    });

    // Lean STT: Groq Whisper key (created empty; set with `aws secretsmanager put-secret-value
    // --secret-id buaya/groq-api-key`). Empty = the original Amazon Transcribe path, unchanged.
    const groqSecret = new secretsmanager.Secret(this, 'GroqApiKey', { secretName: 'buaya/groq-api-key' });

    // Transcribe each uploaded recording: Groq Whisper when the key is set (~35x cheaper),
    // falling back to an Amazon Transcribe batch job (size cap, errors, or no key).
    const transcribeBatchFn = makeFn('TranscribeBatchFn', 'transcribe-batch', {
      RECORDINGS_BUCKET: recordings.bucketName,
      GROQ_SECRET_ARN: groqSecret.secretArn,
    }, { timeout: cdk.Duration.minutes(3), memorySize: 1024 }); // room to download + POST the audio
    recordings.grantReadWrite(transcribeBatchFn);
    groqSecret.grantRead(transcribeBatchFn);
    transcribeBatchFn.addToRolePolicy(
      new iam.PolicyStatement({ actions: ['transcribe:StartTranscriptionJob'], resources: ['*'] }),
    );
    recordings.addEventNotification(
      s3.EventType.OBJECT_CREATED,
      new s3n.LambdaDestination(transcribeBatchFn),
      { prefix: 'recordings/', suffix: '.wav' },
    );
    // The native client uploads compressed audio (m4a, ~0.5MB/min): same pipeline, smaller files.
    recordings.addEventNotification(
      s3.EventType.OBJECT_CREATED,
      new s3n.LambdaDestination(transcribeBatchFn),
      { prefix: 'recordings/', suffix: '.m4a' },
    );

    // On batch completion: clean + analyze (enrichment + verdict) and upgrade the original row.
    // Two Claude calls + an optional Exa fact-check, so give it more room than the 30s default.
    const analyzeFn = makeFn(
      'AnalyzeFn',
      'analyze',
      {
        EVENTS_TABLE: eventsTable.tableName,
        RECORDINGS_BUCKET: recordings.bucketName,
        MODEL_ID: M_NOVAPRO, // clean + structured analysis on the batch transcript
        FALLBACK_MODEL_ID: M_NOVALITE,
        // Amazon Titan Text Embeddings V2: reliable (Amazon model, not Marketplace).
        // analyze.js embeds each row best-effort so /semantic and /ask can do kNN.
        EMBED_MODEL_ID: 'amazon.titan-embed-text-v2:0',
        EXA_SECRET_ARN: exaSecret.secretArn,
      },
      { timeout: cdk.Duration.minutes(2), memorySize: 512 },
    );
    analyzeFn.addToRolePolicy(bedrockInvoke);
    analyzeFn.addToRolePolicy(
      new iam.PolicyStatement({ actions: ['transcribe:GetTranscriptionJob'], resources: ['*'] }),
    );
    recordings.grantRead(analyzeFn);
    eventsTable.grantReadWriteData(analyzeFn);
    exaSecret.grantRead(analyzeFn);
    // Lean STT: transcribe-batch invokes AnalyzeFn directly on the Groq path (no Transcribe job).
    analyzeFn.grantInvoke(transcribeBatchFn);
    transcribeBatchFn.addEnvironment('ANALYZE_FN', analyzeFn.functionName);

    // Presigned recording uploads: the native client PUTs audio without ever holding AWS creds.
    const uploadUrlFn = makeFn('UploadUrlFn', 'upload-url', { RECORDINGS_BUCKET: recordings.bucketName });
    recordings.grantPut(uploadUrlFn);
    httpApi.addRoutes({ path: '/upload-url', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('UploadUrlInt', uploadUrlFn) });

    // Rolling live transcription: short chunks (and a larger fixing window) -> Groq Whisper.
    // Display-only; the full-file batch pass on stop remains the stored truth.
    const sttChunkFn = makeFn('SttChunkFn', 'stt-chunk', { GROQ_SECRET_ARN: groqSecret.secretArn }, { memorySize: 512 });
    groqSecret.grantRead(sttChunkFn);
    httpApi.addRoutes({ path: '/stt-chunk', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('SttChunkInt', sttChunkFn) });

    // EventBridge fires on every Transcribe job state change; we act on COMPLETED/FAILED.
    new events.Rule(this, 'TranscribeDone', {
      eventPattern: {
        source: ['aws.transcribe'],
        detailType: ['Transcribe Job State Change'],
        detail: { TranscriptionJobStatus: ['COMPLETED', 'FAILED'] },
      },
      targets: [new targets.LambdaFunction(analyzeFn)],
    });

    // --- Knowledgebase self-improvement loop ---
    // After AnalyzeFn upgrades a conversation, CuratorFn (invoked async) tidies the KB (a consolidated
    // takeaway on the event) and proposes durable updates to the recording user's standing context.
    // The personal-context proposals are human-in-the-loop: pending until approved via /context/resolve.
    const curatorFn = makeFn('CuratorFn', 'curator', {
      EVENTS_TABLE: eventsTable.tableName,
      USERS_TABLE: usersTable.tableName,
      MODEL_ID: M_NOVAPRO,
      FALLBACK_MODEL_ID: M_NOVALITE,
    }, { timeout: cdk.Duration.seconds(60), memorySize: 512 });
    curatorFn.addToRolePolicy(bedrockInvoke);
    eventsTable.grantReadWriteData(curatorFn);
    usersTable.grantReadWriteData(curatorFn);
    curatorFn.grantInvoke(analyzeFn);
    analyzeFn.addEnvironment('CURATOR_FN', curatorFn.functionName);

    // Human-in-the-loop review of the curator's personal-context proposals.
    const contextFn = makeFn('ContextFn', 'context', { USERS_TABLE: usersTable.tableName });
    usersTable.grantReadWriteData(contextFn);
    httpApi.addRoutes({ path: '/context', methods: [HttpMethod.GET], integration: new HttpLambdaIntegration('ContextGetInt', contextFn) });
    httpApi.addRoutes({ path: '/context/resolve', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('ContextResolveInt', contextFn) });

    // --- Enrichment backfill: tag + classify + (text-inferred) diarize existing transcripts ---
    // Invoke directly to backfill (pass {"force":true} to re-enrich). Additive only.
    const enrichFn = makeFn(
      'EnrichEventsFn',
      'enrich-events',
      { EVENTS_TABLE: eventsTable.tableName, MODEL_ID: M_NOVAPRO, FALLBACK_MODEL_ID: M_NOVALITE }, // Copilot enrichment = structured
      { timeout: cdk.Duration.minutes(5), memorySize: 512 },
    );
    enrichFn.addToRolePolicy(bedrockInvoke);
    eventsTable.grantReadWriteData(enrichFn);

    // --- Outputs ---
    new cdk.CfnOutput(this, 'EnrichEventsFnName', { value: enrichFn.functionName, description: 'aws lambda invoke to backfill tags/category/diarization on existing transcripts' });
    new cdk.CfnOutput(this, 'HttpApiUrl', { value: httpApi.url!, description: 'POST /users, POST /events, GET /users/{userId}/events' });
    new cdk.CfnOutput(this, 'UsersTable', { value: usersTable.tableName });
    new cdk.CfnOutput(this, 'EventsTable', { value: eventsTable.tableName });
    new cdk.CfnOutput(this, 'WebSocketUrl', {
      value: `wss://${wsApi.apiId}.execute-api.${this.region}.amazonaws.com/${stage.stageName}`,
      description: 'Connect the iPhone app / wall here; send {"transcript":"..."} on the default route',
    });
    new cdk.CfnOutput(this, 'RecordingsBucket', {
      value: recordings.bucketName,
      description: 'Browser PUTs recordings/{userId}/{sessionTs}.wav here; set as window.BUAYA_BUCKET',
    });
  }
}
