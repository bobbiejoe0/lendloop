// n8n Code node: "Compose notification" (mode: run once for each item)
//
// Turns a minimal loan event into a message for exactly one recipient.
// It only uses the fields Convex sends: event type, tool name, dates and the
// recipient's name and (optional) email. Nothing about the other party.
const event = $json.event;
const { tool, loan, recipient } = event;
const dates = loan.startDate === loan.endDate ? loan.startDate : `${loan.startDate} to ${loan.endDate}`;

const COPY = {
  'loan.requested': {
    subject: `New request for your ${tool.name}`,
    text: `A neighbour would like to borrow your ${tool.name} (${dates}). Open LendLoop to approve or decline.`,
  },
  'loan.approved': {
    subject: `Your request for ${tool.name} was approved`,
    text: `Good news: you can borrow the ${tool.name} (${dates}). Please return it on time.`,
  },
  'loan.declined': {
    subject: `Your request for ${tool.name} was declined`,
    text: `The owner could not lend the ${tool.name} for ${dates}. Try other dates or another listing.`,
  },
  'loan.cancelled': {
    subject: `A request for ${tool.name} was cancelled`,
    text: `The request for the ${tool.name} (${dates}) was cancelled.`,
  },
  'loan.returned': {
    subject: `${tool.name} marked as returned`,
    text: `Thanks for borrowing the ${tool.name}. The owner has marked it as returned.`,
  },
};

const copy = COPY[event.type];
if (!copy) throw new Error(`Unknown event type: ${event.type}`);

return {
  json: {
    eventId: event.eventId,
    loanId: loan.id,
    to: recipient.email || `user:${recipient.id}`,
    greeting: `Hi ${recipient.name},`,
    subject: copy.subject,
    text: copy.text,
  },
};
