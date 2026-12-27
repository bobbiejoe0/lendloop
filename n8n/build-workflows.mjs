// Builds the importable n8n workflow JSON files in n8n/workflows/ from the
// readable Code node sources in n8n/code/.
//
//   node n8n/build-workflows.mjs
//
// Why a build step: Code node JavaScript is much easier to review, lint and
// diff as real .js files than as escaped strings inside workflow JSON.
// The output contains no secrets: every secret is read at runtime from n8n
// environment variables ($env.LENDLOOP_*), and no credentials are referenced.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const code = (name) => readFileSync(join(here, "code", name), "utf8").trim();
const tag = { id: "LLtagLendLoop001", name: "LendLoop" };

const IDS = {
  request: "LLreqNotify00001",
  overdue: "LLoverdueRemind1",
  error: "LLerrorHandler01",
};

const settings = (withErrorWorkflow) => ({
  executionOrder: "v1",
  saveDataErrorExecution: "all",
  saveDataSuccessExecution: "all",
  saveManualExecutions: true,
  timezone: "UTC",
  ...(withErrorWorkflow ? { errorWorkflow: IDS.error } : {}),
});

const codeNode = (id, name, jsCode, position, extra = {}) => ({
  id,
  name,
  type: "n8n-nodes-base.code",
  typeVersion: 2,
  position,
  parameters: { mode: extra.mode ?? "runOnceForEachItem", jsCode },
  ...(extra.node ?? {}),
});

/** HTTP Request node that POSTs a pre-signed body to Convex, with retries. */
const convexPost = (id, name, path, position) => ({
  id,
  name,
  type: "n8n-nodes-base.httpRequest",
  typeVersion: 4.2,
  position,
  retryOnFail: true,
  maxTries: 3,
  waitBetweenTries: 3000,
  parameters: {
    method: "POST",
    url: `={{ $env.LENDLOOP_CONVEX_SITE_URL }}${path}`,
    sendHeaders: true,
    headerParameters: {
      parameters: [
        { name: "x-lendloop-timestamp", value: "={{ $json.timestamp }}" },
        { name: "x-lendloop-signature", value: "={{ $json.signature }}" },
      ],
    },
    sendBody: true,
    contentType: "raw",
    rawContentType: "application/json",
    body: "={{ $json.body }}",
    options: { timeout: 10000 },
  },
});

const signNode = (id, position) =>
  codeNode(id, "Sign request for Convex", code("sign-for-convex.js"), position);

const connect = (pairs) => {
  const connections = {};
  for (const [from, to, output = 0] of pairs) {
    connections[from] ??= { main: [] };
    while (connections[from].main.length <= output) connections[from].main.push([]);
    connections[from].main[output].push({ node: to, type: "main", index: 0 });
  }
  return connections;
};

// ---------------------------------------------------------------------------
// 1. Request notification: Convex -> n8n webhook
// ---------------------------------------------------------------------------
const requestNotification = {
  id: IDS.request,
  name: "LendLoop: request notification",
  active: false,
  isArchived: false,
  settings: settings(true),
  tags: [tag],
  pinData: {},
  nodes: [
    {
      id: "a1b2c3d4-0001-4000-8000-000000000001",
      name: "Loan event from Convex",
      type: "n8n-nodes-base.webhook",
      typeVersion: 2,
      position: [0, 300],
      webhookId: "5d1c9a52-7d0a-4a5e-9d55-6c656e640001",
      parameters: {
        httpMethod: "POST",
        path: "lendloop-request",
        responseMode: "responseNode",
        options: { rawBody: true },
      },
    },
    codeNode(
      "a1b2c3d4-0001-4000-8000-000000000002",
      "Verify Convex signature",
      code("verify-convex-signature.js"),
      [220, 300],
      { mode: "runOnceForAllItems" },
    ),
    {
      id: "a1b2c3d4-0001-4000-8000-000000000003",
      name: "Signature valid?",
      type: "n8n-nodes-base.if",
      typeVersion: 2.2,
      position: [440, 300],
      parameters: {
        conditions: {
          options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 },
          conditions: [
            {
              id: "c0ffee00-0000-4000-8000-000000000001",
              leftValue: "={{ $json.valid }}",
              rightValue: true,
              operator: { type: "boolean", operation: "true", singleValue: true },
            },
          ],
          combinator: "and",
        },
        options: {},
      },
    },
    {
      id: "a1b2c3d4-0001-4000-8000-000000000004",
      name: "Reject (401)",
      type: "n8n-nodes-base.respondToWebhook",
      typeVersion: 1.1,
      position: [660, 460],
      parameters: {
        respondWith: "json",
        responseBody: '={{ { "error": "invalid_signature" } }}',
        options: { responseCode: 401 },
      },
    },
    {
      id: "a1b2c3d4-0001-4000-8000-000000000005",
      name: "Accept (202)",
      type: "n8n-nodes-base.respondToWebhook",
      typeVersion: 1.1,
      position: [660, 200],
      parameters: {
        respondWith: "json",
        responseBody: '={{ { "accepted": true, "eventId": $json.event.eventId } }}',
        options: { responseCode: 202 },
      },
    },
    {
      id: "a1b2c3d4-0001-4000-8000-000000000006",
      name: "Skip already processed events",
      type: "n8n-nodes-base.removeDuplicates",
      typeVersion: 2,
      position: [880, 200],
      parameters: {
        operation: "removeItemsSeenInPreviousExecutions",
        logic: "removeItemsWithAlreadySeenKeyValues",
        dedupeValue: "={{ $json.event.eventId }}",
        options: {},
      },
    },
    codeNode(
      "a1b2c3d4-0001-4000-8000-000000000007",
      "Compose notification",
      code("compose-request-notification.js"),
      [1100, 200],
    ),
    codeNode(
      "a1b2c3d4-0001-4000-8000-000000000008",
      "Send notification (mock)",
      code("send-mock-notification.js"),
      [1320, 200],
      { node: { retryOnFail: true, maxTries: 3, waitBetweenTries: 2000, onError: "continueErrorOutput" } },
    ),
    codeNode(
      "a1b2c3d4-0001-4000-8000-000000000009",
      "Record as sent",
      `// Idempotency key: one record per Convex event, however often this runs.
return {
  json: {
    convexRequest: {
      idempotencyKey: \`notification:\${$json.eventId}\`,
      loanId: $json.loanId,
      kind: 'notification',
      status: 'sent',
      channel: $json.channel,
      occurredAt: $json.sentAt,
    },
  },
};`,
      [1540, 120],
    ),
    codeNode(
      "a1b2c3d4-0001-4000-8000-000000000010",
      "Record as failed",
      `// The send failed after retries: record it so it shows on the loan in the app.
const original = $('Compose notification').item.json;
return {
  json: {
    convexRequest: {
      idempotencyKey: \`notification:\${original.eventId}\`,
      loanId: original.loanId,
      kind: 'notification',
      status: 'failed',
      detail: String(($json.error && $json.error.message) || $json.error || 'send failed').slice(0, 300),
    },
  },
};`,
      [1540, 300],
    ),
    signNode("a1b2c3d4-0001-4000-8000-000000000011", [1760, 200]),
    convexPost(
      "a1b2c3d4-0001-4000-8000-000000000012",
      "Write back to Convex",
      "/automation/activity",
      [1980, 200],
    ),
  ],
  connections: connect([
    ["Loan event from Convex", "Verify Convex signature"],
    ["Verify Convex signature", "Signature valid?"],
    ["Signature valid?", "Accept (202)", 0],
    ["Signature valid?", "Reject (401)", 1],
    ["Accept (202)", "Skip already processed events"],
    ["Skip already processed events", "Compose notification"],
    ["Compose notification", "Send notification (mock)"],
    ["Send notification (mock)", "Record as sent", 0],
    ["Send notification (mock)", "Record as failed", 1],
    ["Record as sent", "Sign request for Convex"],
    ["Record as failed", "Sign request for Convex"],
    ["Sign request for Convex", "Write back to Convex"],
  ]),
};

// ---------------------------------------------------------------------------
// 2. Overdue reminders: daily schedule -> Convex HTTP endpoint -> write-back
// ---------------------------------------------------------------------------
const overdueReminders = {
  id: IDS.overdue,
  name: "LendLoop: overdue reminders",
  active: false,
  isArchived: false,
  settings: settings(true),
  tags: [tag],
  pinData: {},
  nodes: [
    {
      id: "b1b2c3d4-0002-4000-8000-000000000001",
      name: "Every day at 09:00 UTC",
      type: "n8n-nodes-base.scheduleTrigger",
      typeVersion: 1.2,
      position: [0, 200],
      parameters: { rule: { interval: [{ field: "days", triggerAtHour: 9 }] } },
    },
    {
      id: "b1b2c3d4-0002-4000-8000-000000000002",
      name: "Run now (manual test)",
      type: "n8n-nodes-base.manualTrigger",
      typeVersion: 1,
      position: [0, 400],
      parameters: {},
    },
    codeNode(
      "b1b2c3d4-0002-4000-8000-000000000003",
      "Ask for overdue loans",
      `// Convex decides what "today" is; we only cap the batch size.
return [{ json: { convexRequest: { limit: 50 } } }];`,
      [220, 300],
      { mode: "runOnceForAllItems" },
    ),
    signNode("b1b2c3d4-0002-4000-8000-000000000004", [440, 300]),
    convexPost(
      "b1b2c3d4-0002-4000-8000-000000000005",
      "Fetch overdue loans",
      "/automation/overdue-loans",
      [660, 300],
    ),
    {
      id: "b1b2c3d4-0002-4000-8000-000000000006",
      name: "One item per loan",
      type: "n8n-nodes-base.splitOut",
      typeVersion: 1,
      position: [880, 300],
      parameters: { fieldToSplitOut: "loans", options: {} },
    },
    codeNode(
      "b1b2c3d4-0002-4000-8000-000000000007",
      "Send reminder (mock)",
      code("send-mock-reminder.js"),
      [1100, 300],
      { node: { retryOnFail: true, maxTries: 3, waitBetweenTries: 2000, onError: "continueErrorOutput" } },
    ),
    codeNode(
      "b1b2c3d4-0002-4000-8000-000000000008",
      "Record as sent",
      `// reminderKey comes from Convex: reminder:<loanId>:<date>. Same key = same record.
return {
  json: {
    convexRequest: {
      idempotencyKey: $json.reminderKey,
      loanId: $json.loanId,
      kind: 'reminder',
      status: 'sent',
      channel: $json.channel,
      occurredAt: $json.sentAt,
    },
  },
};`,
      [1320, 220],
    ),
    codeNode(
      "b1b2c3d4-0002-4000-8000-000000000009",
      "Record as failed",
      `// Failed after retries: record it (the loan stays in tomorrow's list, and a later success upgrades this record).
const loan = $('One item per loan').item.json;
return {
  json: {
    convexRequest: {
      idempotencyKey: loan.reminderKey,
      loanId: loan.loanId,
      kind: 'reminder',
      status: 'failed',
      detail: String(($json.error && $json.error.message) || $json.error || 'send failed').slice(0, 300),
    },
  },
};`,
      [1320, 400],
    ),
    {
      ...signNode("b1b2c3d4-0002-4000-8000-000000000010", [1540, 300]),
      name: "Sign write-back",
    },
    convexPost(
      "b1b2c3d4-0002-4000-8000-000000000011",
      "Write back to Convex",
      "/automation/activity",
      [1760, 300],
    ),
  ],
  connections: connect([
    ["Every day at 09:00 UTC", "Ask for overdue loans"],
    ["Run now (manual test)", "Ask for overdue loans"],
    ["Ask for overdue loans", "Sign request for Convex"],
    ["Sign request for Convex", "Fetch overdue loans"],
    ["Fetch overdue loans", "One item per loan"],
    ["One item per loan", "Send reminder (mock)"],
    ["Send reminder (mock)", "Record as sent", 0],
    ["Send reminder (mock)", "Record as failed", 1],
    ["Record as sent", "Sign write-back"],
    ["Record as failed", "Sign write-back"],
    ["Sign write-back", "Write back to Convex"],
  ]),
};

// ---------------------------------------------------------------------------
// 3. Error workflow: any failed execution of the two workflows above
// ---------------------------------------------------------------------------
const errorHandler = {
  id: IDS.error,
  name: "LendLoop: error handler",
  active: false,
  isArchived: false,
  settings: settings(false),
  tags: [tag],
  pinData: {},
  nodes: [
    {
      id: "c1b2c3d4-0003-4000-8000-000000000001",
      name: "When a LendLoop workflow fails",
      type: "n8n-nodes-base.errorTrigger",
      typeVersion: 1,
      position: [0, 200],
      parameters: {},
    },
    codeNode(
      "c1b2c3d4-0003-4000-8000-000000000002",
      "Describe failure",
      code("report-failure.js"),
      [220, 200],
      { mode: "runOnceForAllItems" },
    ),
    signNode("c1b2c3d4-0003-4000-8000-000000000003", [440, 200]),
    convexPost(
      "c1b2c3d4-0003-4000-8000-000000000004",
      "Report failure to Convex",
      "/automation/failures",
      [660, 200],
    ),
  ],
  connections: connect([
    ["When a LendLoop workflow fails", "Describe failure"],
    ["Describe failure", "Sign request for Convex"],
    ["Sign request for Convex", "Report failure to Convex"],
  ]),
};

const outputs = {
  "lendloop-request-notification.json": requestNotification,
  "lendloop-overdue-reminders.json": overdueReminders,
  "lendloop-error-handler.json": errorHandler,
};

for (const [file, workflow] of Object.entries(outputs)) {
  const json = JSON.stringify(workflow, null, 2) + "\n";
  // Guard rail: refuse to write anything that looks like an inline secret.
  if (/v1=[0-9a-f]{64}|sk_(test|live)_|whsec_|"password"/i.test(json)) {
    throw new Error(`Refusing to write ${file}: it looks like it contains a secret`);
  }
  writeFileSync(join(here, "workflows", file), json);
  console.log(`wrote n8n/workflows/${file}`);
}
