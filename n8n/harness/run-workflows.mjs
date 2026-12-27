// Local stand-in runner for the exported n8n workflows in n8n/workflows/.
//
// It is NOT n8n. It executes the same workflow JSON (same Code node sources,
// same connections, same expressions) with a small interpreter that supports
// only the node types LendLoop uses. Use it to check the Convex <-> n8n
// contract when a real n8n instance is not available. Real n8n remains the
// supported runtime (see README "Automation").
//
//   node n8n/harness/run-workflows.mjs serve [port]   # webhook server (request notifications)
//   node n8n/harness/run-workflows.mjs overdue        # run the overdue-reminders workflow once
//
// Required environment (same names as in n8n):
//   LENDLOOP_CONVEX_SITE_URL, LENDLOOP_CONVEX_TO_N8N_SECRET, LENDLOOP_N8N_TO_CONVEX_SECRET
// Optional: LENDLOOP_MOCK_FAIL=true to exercise the failure path.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const load = (name) => JSON.parse(readFileSync(join(here, "..", "workflows", `${name}.json`), "utf8"));
const WORKFLOWS = {
  request: load("lendloop-request-notification"),
  overdue: load("lendloop-overdue-reminders"),
  error: load("lendloop-error-handler"),
};

const nodeRequire = createRequire(import.meta.url);
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith("LENDLOOP_")));
const seenKeys = new Set(); // removeDuplicates state for this process
const log = (...args) => console.log("[harness]", ...args);

class NodeError extends Error {
  constructor(node, cause) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.node = node;
  }
}

/** Evaluate an n8n "={{ ... }}" expression (or return a plain value). */
function evaluate(value, scope) {
  if (typeof value !== "string" || !value.startsWith("=")) return value;
  const template = value.slice(1);
  const whole = template.match(/^\{\{([\s\S]*)\}\}$/);
  const run = (expr) => vm.runInNewContext(`(${expr})`, { ...scope });
  if (whole) return run(whole[1]);
  return template.replace(/\{\{([\s\S]*?)\}\}/g, (_, expr) => String(run(expr)));
}

async function runCode(node, items, ctx) {
  const mode = node.parameters.mode ?? "runOnceForAllItems";
  const exec = async (scope) => {
    const sandbox = {
      ...scope,
      $env: env,
      $input: { first: () => items[0], last: () => items.at(-1), all: () => items, item: scope.$item },
      $: (name) => {
        const out = ctx.outputs.get(name) ?? [];
        const index = scope.$itemIndex ?? 0;
        return { item: out[index] ?? out[0], first: () => out[0], all: () => out };
      },
      require: (m) => {
        if (m !== "crypto") throw new Error(`Module '${m}' is not allowed in Code nodes`);
        return nodeRequire("node:crypto");
      },
      console,
      Buffer,
      Date,
      JSON,
      Math,
      String,
      Number,
      Error,
    };
    const fn = vm.runInNewContext(`(async () => {\n${node.parameters.jsCode}\n})`, sandbox);
    return fn();
  };
  const normalise = (result) => (Array.isArray(result) ? result : [result]).map((r) => (r.json ? r : { json: r }));
  if (mode === "runOnceForEachItem") {
    const out = [];
    for (const [i, item] of items.entries()) {
      out.push(...normalise(await exec({ $json: item.json, $item: item, $itemIndex: i })));
    }
    return out;
  }
  return normalise(await exec({ $json: items[0]?.json }));
}

async function runHttp(node, items) {
  const out = [];
  for (const item of items) {
    const scope = { $json: item.json, $env: env };
    const p = node.parameters;
    const headers = { "content-type": p.rawContentType ?? "application/json" };
    for (const h of p.headerParameters?.parameters ?? []) headers[h.name] = String(evaluate(h.value, scope));
    const url = evaluate(p.url, scope);
    const res = await fetch(url, {
      method: p.method,
      headers,
      body: evaluate(p.body, scope),
      signal: AbortSignal.timeout(p.options?.timeout ?? 10_000),
    });
    const text = await res.text();
    log(`${node.name}: POST ${new URL(url).pathname} -> ${res.status} ${text.slice(0, 160)}`);
    if (!res.ok) throw new Error(`Request failed with status code ${res.status}`);
    out.push({ json: text ? JSON.parse(text) : {} });
  }
  return out;
}

/** Run one node. Returns an array of outputs (each an array of items). */
async function runNode(node, items, ctx) {
  const t = node.type.replace("n8n-nodes-base.", "");
  switch (t) {
    case "code":
      return [await runCode(node, items, ctx)];
    case "httpRequest":
      return [await runHttp(node, items)];
    case "if": {
      const cond = node.parameters.conditions.conditions[0];
      const yes = [];
      const no = [];
      for (const item of items) (evaluate(cond.leftValue, { $json: item.json }) === true ? yes : no).push(item);
      return [yes, no];
    }
    case "respondToWebhook":
      if (items.length && !ctx.response) {
        ctx.response = {
          status: node.parameters.options?.responseCode ?? 200,
          body: evaluate(node.parameters.responseBody, { $json: items[0].json }),
        };
        ctx.respond?.(ctx.response);
      }
      return [items];
    case "removeDuplicates": {
      const kept = items.filter((item) => {
        const key = String(evaluate(node.parameters.dedupeValue, { $json: item.json }));
        if (seenKeys.has(key)) return false;
        seenKeys.add(key);
        return true;
      });
      if (kept.length < items.length) log(`${node.name}: dropped ${items.length - kept.length} duplicate(s)`);
      return [kept];
    }
    case "splitOut":
      return [items.flatMap((item) => (item.json[node.parameters.fieldToSplitOut] ?? []).map((json) => ({ json })))];
    default:
      throw new Error(`Node type ${node.type} is not supported by the harness`);
  }
}

async function withRetries(node, fn) {
  const tries = node.retryOnFail ? node.maxTries ?? 3 : 1;
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= tries) throw err;
      await new Promise((r) => setTimeout(r, Math.min(node.waitBetweenTries ?? 1000, 1000)));
    }
  }
}

/** Execute a workflow from `startNode` with `items`. Unhandled errors go to the error workflow. */
async function execute(workflow, startNode, items, ctx = {}) {
  ctx.outputs = new Map();
  const executionId = createHash("sha1").update(`${Date.now()}${Math.random()}`).digest("hex").slice(0, 12);
  const byName = new Map(workflow.nodes.map((n) => [n.name, n]));
  const queue = [[startNode, items]];
  let lastNode = startNode;
  try {
    while (queue.length) {
      const [name, input] = queue.shift();
      const node = byName.get(name);
      lastNode = name;
      let outputs;
      if (node.type.endsWith("Trigger") || node.type.endsWith(".webhook")) {
        outputs = [input];
      } else {
        try {
          outputs = await withRetries(node, () => runNode(node, input, ctx));
        } catch (err) {
          if (node.onError !== "continueErrorOutput") throw new NodeError(name, err);
          log(`${name}: error routed to error output (${err.message})`);
          outputs = [[], input.map(() => ({ json: { error: { message: err.message } } }))];
        }
      }
      ctx.outputs.set(name, outputs.flat());
      (workflow.connections[name]?.main ?? []).forEach((targets, i) => {
        const out = outputs[i] ?? [];
        if (out.length) for (const t of targets) queue.push([t.node, out]);
      });
    }
    log(`${workflow.name}: execution ${executionId} succeeded`);
    return { ok: true };
  } catch (err) {
    log(`${workflow.name}: execution ${executionId} FAILED at "${err.node ?? lastNode}": ${err.message}`);
    if (workflow.settings?.errorWorkflow) {
      const trigger = WORKFLOWS.error.nodes.find((n) => n.type.endsWith("errorTrigger")).name;
      await execute(WORKFLOWS.error, trigger, [
        {
          json: {
            execution: { id: executionId, lastNodeExecuted: err.node ?? lastNode, error: { message: err.message } },
            workflow: { id: workflow.id, name: workflow.name },
          },
        },
      ]);
    }
    return { ok: false, error: err.message };
  }
}

function requireEnv() {
  const missing = ["LENDLOOP_CONVEX_SITE_URL", "LENDLOOP_CONVEX_TO_N8N_SECRET", "LENDLOOP_N8N_TO_CONVEX_SECRET"].filter(
    (k) => !env[k],
  );
  if (missing.length) {
    console.error(`Missing environment: ${missing.join(", ")}`);
    process.exit(1);
  }
}

const [command = "serve", arg] = process.argv.slice(2);
requireEnv();

if (command === "overdue") {
  const trigger = WORKFLOWS.overdue.nodes.find((n) => n.type.endsWith("manualTrigger")).name;
  const result = await execute(WORKFLOWS.overdue, trigger, [{ json: {} }]);
  process.exit(result.ok ? 0 : 1);
} else if (command === "serve") {
  const webhook = WORKFLOWS.request.nodes.find((n) => n.type.endsWith(".webhook"));
  const path = `/webhook/${webhook.parameters.path}`;
  const port = Number(arg ?? 5678);
  createServer((req, res) => {
    if (req.method !== "POST" || req.url !== path) {
      res.writeHead(404).end();
      return;
    }
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", async () => {
      const raw = Buffer.concat(chunks);
      let body = {};
      try {
        body = JSON.parse(raw.toString("utf8"));
      } catch {
        /* the signature check rejects it */
      }
      const item = {
        json: { headers: req.headers, params: {}, query: {}, body },
        binary: { data: { data: raw.toString("base64"), mimeType: "application/json" } },
      };
      log(`webhook: event ${req.headers["x-lendloop-event-id"] ?? "?"} received`);
      let answered = false;
      const respond = ({ status, body: out }) => {
        answered = true;
        res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(out));
      };
      const result = await execute(WORKFLOWS.request, webhook.name, [item], { respond });
      if (!answered) res.writeHead(result.ok ? 200 : 500).end();
    });
  }).listen(port, () => log(`listening on http://localhost:${port}${path}`));
} else {
  console.error(`Unknown command: ${command}`);
  process.exit(1);
}
