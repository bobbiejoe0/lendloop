// n8n Code node: "Send notification (mock)" (mode: run once for each item)
//
// Stands in for an email/Slack/Discord node. The message is logged to the n8n
// process output and kept in the execution data so it can be inspected.
// To go live, replace this node with e.g. the Send Email or Slack node.
// Set LENDLOOP_MOCK_FAIL=true to simulate a delivery failure and exercise the
// failure path.
if ($env.LENDLOOP_MOCK_FAIL === 'true') {
  throw new Error(`Mock delivery to ${$json.to} failed (LENDLOOP_MOCK_FAIL=true)`);
}

const channel = 'mock-email';
console.log(`[LendLoop ${channel}] to=${$json.to} subject="${$json.subject}" body="${$json.greeting} ${$json.text}"`);

return {
  json: {
    ...$json,
    channel,
    sentAt: new Date().toISOString(),
  },
};
