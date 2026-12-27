// n8n Code node: "Describe failure" (mode: run once for all items)
//
// Runs in the error workflow. Builds a short, data-minimised failure report
// for Convex (workflow, execution id, node, message). The execution id is the
// idempotency key, so a retried report is stored only once.
const data = $input.first().json;
const execution = data.execution || {};
const trigger = data.trigger || {};
const error = execution.error || trigger.error || {};

const executionId = String(execution.id || `trigger-${Date.now()}`);
const message = String(error.message || 'Unknown error').slice(0, 500);
const node = execution.lastNodeExecuted || (error.node && error.node.name) || undefined;

console.error(`[LendLoop error workflow] ${data.workflow && data.workflow.name}: ${message} (execution ${executionId})`);

return [
  {
    json: {
      convexRequest: {
        idempotencyKey: `failure:${executionId.replace(/[^A-Za-z0-9:_-]/g, '_')}`,
        workflow: String((data.workflow && data.workflow.name) || 'unknown').slice(0, 120),
        executionId: executionId.slice(0, 64),
        ...(node ? { node: String(node).slice(0, 120) } : {}),
        message,
        occurredAt: new Date().toISOString(),
      },
    },
  },
];
