// n8n Code node: "Send reminder (mock)" (mode: run once for each item)
//
// One item per overdue loan, straight from Convex's /automation/overdue-loans.
// Logs a mock email to the borrower. Replace with a real email/Slack node to go live.
// Set LENDLOOP_MOCK_FAIL=true to simulate failures (the error output records them).
if ($env.LENDLOOP_MOCK_FAIL === 'true') {
  throw new Error(`Mock reminder for loan ${$json.loanId} failed (LENDLOOP_MOCK_FAIL=true)`);
}

const { borrower, toolName, endDate, daysOverdue } = $json;
const to = borrower.email || `user:${borrower.id}`;
const days = daysOverdue === 1 ? '1 day' : `${daysOverdue} days`;
const text = `Hi ${borrower.name}, the ${toolName} you borrowed was due back on ${endDate} (${days} ago). Please return it or message the owner on LendLoop.`;

console.log(`[LendLoop mock-email] to=${to} subject="Reminder: ${toolName} is overdue" body="${text}"`);

return {
  json: {
    loanId: $json.loanId,
    reminderKey: $json.reminderKey,
    channel: 'mock-email',
    sentAt: new Date().toISOString(),
  },
};
