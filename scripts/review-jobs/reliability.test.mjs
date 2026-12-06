import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const databasePrefix = "agentverse-review-reliability-";
const fixtures = {
  duplicate: { title: "重复提交", brief: "从详情页读取并展示备用编号。", mode: "self-review" },
  timeout: { title: "模型超时", brief: "从详情页读取并展示序列编号。", mode: "self-review" },
  cancelRunning: { title: "停止运行中任务", brief: "从详情页读取并展示申请编号。", mode: "self-review" },
  cancelQueued: { title: "停止排队任务", brief: "从详情页读取并展示订单编号。", mode: "self-review" },
  afterCancel: { title: "停止后提交", brief: "从详情页读取并展示支付编号。", mode: "self-review" },
  restart: { title: "执行器重启", brief: "从详情页读取并展示原始编号。", mode: "independent" },
};
const draft = {
  summary: "原样展示已有编号",
  requirements: [{ title: "显示编号", rule: "原样显示已有编号", acceptance: "详情页可见原编号" }],
  questions: [],
};
const usage = { inputTokens: 27, outputTokens: 13 };
const relayKey = "isolated-review-reliability-key";

const previewProgram = `
  import { preview } from 'vite';
  const { httpServer } = await preview({
    build: { outDir: process.argv[1] },
    preview: { host: '127.0.0.1', port: 0, strictPort: true },
  });
  process.send({ port: httpServer.address().port });
`;

function sendResponses(res, output) {
  const result = {
    id: "simulated-result", status: "completed", created_at: 1, output: [],
    usage: { input_tokens: usage.inputTokens, output_tokens: usage.outputTokens },
  };
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  for (const event of [
    { type: "response.output_text.delta", delta: JSON.stringify(output) },
    { type: "response.completed", response: result },
  ]) res.write(`data: ${JSON.stringify(event)}\n\n`);
  res.end();
}

async function until(name, check, timeoutMs = 25_000) {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    const result = await check();
    if (result) return result;
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${name}`);
}

async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  child.kill();
  await exited;
}

async function request(origin, path = "", init = {}) {
  const response = await fetch(`${origin}/api/review-jobs${path}`, {
    ...init, signal: AbortSignal.timeout(5_000), redirect: "error",
  });
  return { status: response.status, data: await response.json() };
}

function submit(origin, fixture, key) {
  return request(origin, "", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify(fixture),
  });
}

function cancel(origin, id) {
  return request(origin, `/${id}/cancel`, { method: "POST", headers: { Origin: origin } });
}

async function waitForStatus(origin, id, status) {
  return until(`job ${status}`, async () => {
    const result = await request(origin, `/${id}`);
    assert.equal(result.status, 200);
    return result.data.status === status && result.data;
  });
}

async function readAttempts(origin, id) {
  const result = await request(origin, `/${id}/attempts`);
  assert.equal(result.status, 200);
  assert.equal(result.data.jobId, id);
  assert.equal(JSON.stringify(result.data).includes(relayKey), false);
  assert.equal(JSON.stringify(result.data).includes("详情页读取"), false);
  return result.data.attempts;
}

test("SQLite background review reliability", { timeout: 120_000 }, async (t) => {
  const scratch = await mkdtemp(join(tmpdir(), databasePrefix));
  const staticDir = join(scratch, "preview");
  const children = [];
  const modelCalls = [];
  const unexpected = [];
  const callsFor = (scenario) => modelCalls.filter((call) => call.scenario === scenario);
  let cancelledConnectionClosed = false;

  const relay = createServer(async (req, res) => {
    try {
      assert.equal(req.method, "POST");
      assert.equal(req.url, "/v1/responses");
      assert.equal(req.headers.authorization, `Bearer ${relayKey}`);
      let contents = "";
      for await (const part of req) contents += part;
      const payload = JSON.parse(contents);
      assert.equal(payload.model, "reliability-model");
      const input = JSON.parse(payload.input[0].content);
      const scenario = Object.entries(fixtures).find(([, fixture]) => fixture.brief === input.brief)?.[0];
      assert(scenario);
      const stage = payload.instructions.includes("然后自审") ? "self-reviewing"
        : payload.instructions.includes("需求评审员") ? "reviewing" : "analyzing";
      modelCalls.push({ scenario, stage });
      const count = callsFor(scenario).filter((call) => call.stage === stage).length;
      if (stage === "reviewing") {
        assert.equal(input.draft.summary, draft.summary);
        assert.equal(input.draft.requirements[0].id, "R1");
      }
      if (scenario === "cancelRunning" && count === 1) {
        res.once("close", () => { cancelledConnectionClosed = true; });
        return;
      }
      if ((scenario === "timeout" || (scenario === "restart" && stage === "reviewing")) && count === 1) {
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.write(": pending\n\n");
        return;
      }
      sendResponses(res, stage === "reviewing" ? { issues: [] }
        : stage === "self-reviewing" ? { ...draft, issues: [] } : draft);
    } catch (failure) {
      unexpected.push(failure.message);
      res.writeHead(500).end("Invalid mock request");
    }
  });

  t.after(async () => {
    await Promise.all(children.map(stop));
    relay.closeAllConnections();
    if (relay.listening) await new Promise((done) => relay.close(done));
    const target = await realpath(scratch);
    assert.equal(dirname(target), await realpath(tmpdir()));
    assert(basename(target).startsWith(databasePrefix));
    await rm(target, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  await mkdir(staticDir);
  await writeFile(join(staticDir, "index.html"), "<!doctype html><title>Review job test</title>");
  relay.listen(0, "127.0.0.1");
  await once(relay, "listening");

  async function startPreview(timeoutMs = 90_000, model = "reliability-model") {
    const child = spawn(process.execPath, ["--input-type=module", "--eval", previewProgram, staticDir], {
      cwd: root,
      env: {
        ...process.env,
        NO_PROXY: "127.0.0.1,localhost",
        no_proxy: "127.0.0.1,localhost",
        VITE_LOCAL_AGENT_RELAY_BASE_URL: `http://127.0.0.1:${relay.address().port}/v1`,
        VITE_LOCAL_AGENT_RELAY_PROTOCOL: "responses",
        VITE_LOCAL_AGENT_RELAY_MODEL: model,
        AGENT_RELAY_API_KEY: relayKey,
        AGENT_REVIEW_JOBS_DB: join(scratch, "review-jobs.sqlite"),
        AGENT_REVIEW_MODEL_TIMEOUT_MS: String(timeoutMs),
      },
      windowsHide: true, stdio: ["ignore", "ignore", "pipe", "ipc"],
    });
    children.push(child);
    let output = "";
    child.stderr.on("data", (bytes) => { output += bytes; });
    const message = await Promise.race([
      once(child, "message", { signal: AbortSignal.timeout(15_000) }).then(([value]) => value),
      once(child, "exit").then(([code]) => { throw new Error(`Preview exited during startup (${code})\n${output}`); }),
    ]);
    assert(Number.isInteger(message.port) && message.port > 0);
    return { child, origin: `http://127.0.0.1:${message.port}` };
  }

  const modelTimeoutMs = 750;
  const first = await startPreview(modelTimeoutMs);
  const second = await startPreview(modelTimeoutMs);
  await t.test("Concurrent replay uses one task and one model attempt", async () => {
    const requests = await Promise.all([first, second, first, second].map(({ origin }) =>
      submit(origin, fixtures.duplicate, "duplicate-key")));
    assert(requests.every(({ status, data }) => status === 202 && data.id === requests[0].data.id));
    const id = requests[0].data.id;
    assert.equal((await submit(first.origin, { ...fixtures.duplicate, title: "不同需求" }, "duplicate-key")).status, 409);
    await waitForStatus(first.origin, id, "succeeded");
    assert.equal(callsFor("duplicate").length, 1);
    const [attempt, ...extra] = await readAttempts(first.origin, id);
    assert.deepEqual(extra, []);
    assert.equal(attempt.stage, "self-reviewing");
    assert.equal(attempt.status, "succeeded");
    assert(attempt.finishedAt >= attempt.startedAt && attempt.durationMs >= 0);
    assert.deepEqual(attempt.usage, usage);
    assert.equal(attempt.error, null);
  });
  await stop(second.child);

  await t.test("A stalled model stream records timeout and later retry under the same task", async () => {
    const submission = await submit(first.origin, fixtures.timeout, "timeout-key");
    assert.equal(submission.status, 202);
    const { id } = submission.data;
    await waitForStatus(first.origin, id, "failed");
    const [timedOut] = await readAttempts(first.origin, id);
    assert.equal(timedOut.status, "failed");
    assert.equal(timedOut.error.code, "timeout");
    assert.equal(timedOut.usage, null);
    assert(timedOut.durationMs >= modelTimeoutMs - 20);
    const retry = await request(first.origin, `/${id}/retry`, { method: "POST", headers: { Origin: first.origin } });
    assert.equal(retry.status, 202);
    assert.equal(retry.data.id, id);
    await waitForStatus(first.origin, id, "succeeded");
    const [previous, completed, ...extra] = await readAttempts(first.origin, id);
    assert.deepEqual(previous, timedOut);
    assert.equal(completed.status, "succeeded");
    assert.deepEqual(completed.usage, usage);
    assert.deepEqual(extra, []);
    assert.equal(callsFor("timeout").length, 2);
  });
  await stop(first.child);

  const original = await startPreview();
  const cancelledJobs = [];
  await t.test("Cancelling from another server stops queued and running jobs", async () => {
    // A different model profile can cancel by ID but cannot claim the owner's queued work.
    const canceller = await startPreview(90_000, "canceller-model");
    try {
      assert.equal((await cancel(canceller.origin, "00000000-0000-4000-8000-000000000000")).status, 404);
      const running = await submit(original.origin, fixtures.cancelRunning, "cancel-running-key");
      assert.equal(running.status, 202);
      await until("stalled cancellation request", () => callsFor("cancelRunning").length === 1);
      const queued = await submit(original.origin, fixtures.cancelQueued, "cancel-queued-key");
      assert.equal(queued.status, 202);
      assert.equal((await request(canceller.origin, `/${queued.data.id}`)).data.status, "queued");

      for (const { data: { id } } of [queued, running]) {
        const cancelled = { id, status: "cancelled" };
        assert.equal((await request(canceller.origin, `/${id}/cancel`, { method: "POST" })).status, 403);
        assert.deepEqual(await cancel(canceller.origin, id), { status: 200, data: cancelled });
        assert.deepEqual(await cancel(canceller.origin, id), { status: 200, data: cancelled });
        cancelledJobs.push(cancelled);
      }
      await until("cancelled model connection to close", () => cancelledConnectionClosed, 10_000);

      const queuedReplay = await submit(original.origin, fixtures.cancelQueued, "cancel-queued-key");
      assert.deepEqual(queuedReplay, { status: 202, data: cancelledJobs[0] });
      assert.deepEqual(await readAttempts(canceller.origin, queued.data.id), []);
      const [attempt, ...extra] = await readAttempts(canceller.origin, running.data.id);
      assert.deepEqual(extra, []);
      assert.equal(attempt.status, "interrupted");
      assert.deepEqual(attempt.error, { code: "interrupted", message: "评审任务已手动停止。" });
      assert.equal(attempt.usage, null);
      assert(attempt.finishedAt >= attempt.startedAt);

      const next = await submit(original.origin, fixtures.afterCancel, "after-cancel-key");
      assert.equal(next.status, 202);
      const completed = await waitForStatus(original.origin, next.data.id, "succeeded");
      assert.deepEqual(await cancel(canceller.origin, completed.id), { status: 200, data: completed });
      assert.equal(callsFor("cancelQueued").length, 0);
      assert.equal(callsFor("cancelRunning").length, 1);
      assert.equal(callsFor("afterCancel").length, 1);
    } finally {
      await stop(canceller.child);
    }
  });

  await t.test("A new Worker resumes a saved draft and records the interrupted review", async () => {
    const submission = await submit(original.origin, fixtures.restart, "restart-key");
    assert.equal(submission.status, 202);
    const { id } = submission.data;
    await until("first independent reviewer", () => callsFor("restart").some(({ stage }) => stage === "reviewing"));
    const before = await readAttempts(original.origin, id);
    assert.deepEqual(before.map(({ stage, status }) => [stage, status]), [["analyzing", "succeeded"], ["reviewing", "running"]]);
    await stop(original.child);
    const recovered = await startPreview();
    await until("restarted Worker without a client query", () => callsFor("restart").length === 3, 35_000);
    await waitForStatus(recovered.origin, id, "succeeded");
    const attempts = await readAttempts(recovered.origin, id);
    assert.deepEqual(attempts.map(({ stage, status }) => [stage, status]), [
      ["analyzing", "succeeded"], ["reviewing", "interrupted"], ["reviewing", "succeeded"],
    ]);
    assert.equal(attempts[1].error.code, "interrupted");
    assert.equal(attempts[1].durationMs, null);
    assert.equal(attempts[1].usage, null);
    assert.deepEqual(attempts[0], before[0]);
    assert.deepEqual(attempts[2].usage, usage);
    assert.deepEqual(callsFor("restart").map(({ stage }) => stage), ["analyzing", "reviewing", "reviewing"]);
    for (const cancelled of cancelledJobs) {
      assert.deepEqual(await request(recovered.origin, `/${cancelled.id}`), { status: 200, data: cancelled });
    }
    assert.deepEqual(unexpected, []);
  });
});
