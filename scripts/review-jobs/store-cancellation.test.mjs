import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { openReviewJobStore } from "../../server/review-jobs/store.ts";

const input = { title: "展示编号", brief: "详情页展示已有编号。", mode: "independent" };
const checkpoint = {
  draft: { summary: "显示原编号", requirements: [], questions: [] },
  analyst: { provider: "openai", model: "fixture", viaRelay: true },
  addressedIssues: [],
};

async function withDatabase(callback) {
  const directory = await mkdtemp(join(tmpdir(), "agentverse-review-cancellation-"));
  try {
    await callback(join(directory, "review.sqlite"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function prepareLegacyStore(database, version) {
  database.exec(`
    CREATE TABLE initial_review_jobs (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      brief TEXT NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('independent', 'self-review')),
      worker_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
      stage TEXT CHECK (stage IN ('analyzing', 'self-reviewing', 'reviewing')),
      version TEXT,
      error TEXT${version === "0.58" ? ", idempotency_key TEXT, profile_key TEXT, lease_until INTEGER" : ""}
    ) STRICT;
  `);
}

test("Migrating v0.58 preserves attempts and prevents a cancelled Worker from committing", async () => {
  await withDatabase(async (path) => {
    const legacy = new DatabaseSync(path);
    try {
      prepareLegacyStore(legacy, "0.58");
      legacy.exec(`
        CREATE UNIQUE INDEX initial_review_jobs_idempotency_key ON initial_review_jobs(idempotency_key);
        CREATE TABLE initial_review_job_attempts (
          id INTEGER PRIMARY KEY, job_id TEXT NOT NULL REFERENCES initial_review_jobs(id),
          worker_id TEXT NOT NULL, stage TEXT NOT NULL, status TEXT NOT NULL, started_at INTEGER NOT NULL,
          finished_at INTEGER, duration_ms INTEGER, input_tokens INTEGER, output_tokens INTEGER,
          error_code TEXT, error_message TEXT
        ) STRICT;
      `);
      legacy.prepare(`
        INSERT INTO initial_review_jobs
        VALUES ('existing', ?, ?, ?, 'old-worker', 'running', 'reviewing', ?, NULL, 'old-key', 'same-profile', ?)
      `).run(input.title, input.brief, input.mode, JSON.stringify(checkpoint), Date.now() + 60_000);
      legacy.exec(`
        INSERT INTO initial_review_job_attempts VALUES
          (7, 'existing', 'old-worker', 'analyzing', 'succeeded', 1, 10, 9, 27, 13, NULL, NULL),
          (8, 'existing', 'old-worker', 'reviewing', 'running', 11, NULL, NULL, NULL, NULL, NULL, NULL);
      `);
    } finally {
      legacy.close();
    }

    const jobs = await openReviewJobStore(path);
    try {
      const worker = await openReviewJobStore(path);
      try {
        const before = { id: "existing", status: "running", stage: "reviewing" };
        assert.deepEqual(jobs.enqueue(input, "same-profile", "old-key"), before);
        assert.equal(worker.renew("existing", "old-worker"), true);

        const cancelled = { id: "existing", status: "cancelled" };
        assert.deepEqual(jobs.cancel("existing"), cancelled);
        assert.deepEqual(jobs.cancel("existing"), cancelled);
        assert.deepEqual(jobs.enqueue(input, "same-profile", "old-key"), cancelled);
        assert.equal(worker.renew("existing", "old-worker"), false);
        assert.equal(worker.succeed("existing", "old-worker", checkpoint, { attemptId: 8, durationMs: 9, usage: null }), false);
        assert.equal(worker.claimNext("old-worker", "same-profile"), undefined);
        assert.deepEqual(worker.get("existing"), cancelled);

        const [analyzing, reviewing] = jobs.attempts("existing");
        assert.deepEqual([analyzing.id, analyzing.status, analyzing.durationMs, analyzing.usage],
          [7, "succeeded", 9, { inputTokens: 27, outputTokens: 13 }]);
        assert.deepEqual([reviewing.id, reviewing.status, reviewing.error],
          [8, "interrupted", { code: "interrupted", message: "评审任务已手动停止。" }]);
        assert(reviewing.finishedAt >= reviewing.startedAt);
      } finally {
        worker.close();
      }
    } finally {
      jobs.close();
    }

    const migrated = new DatabaseSync(path);
    try {
      assert.deepEqual(migrated.prepare("PRAGMA foreign_key_check").all(), []);
      assert.equal(migrated.prepare("PRAGMA foreign_key_list(initial_review_job_attempts)").get().table, "initial_review_jobs");
      const row = migrated.prepare("SELECT version, worker_id, stage, lease_until FROM initial_review_jobs").get();
      assert.deepEqual({ ...row }, { version: JSON.stringify(checkpoint), worker_id: "", stage: null, lease_until: null });
    } finally {
      migrated.close();
    }
  });
});

test("Migrating v0.55 keeps the old retry path and supports stopping the requeued job", async () => {
  await withDatabase(async (path) => {
    const legacy = new DatabaseSync(path);
    try {
      prepareLegacyStore(legacy, "0.55");
      legacy.prepare(`
        INSERT INTO initial_review_jobs VALUES ('existing', ?, ?, ?, '', 'queued', NULL, NULL, NULL)
      `).run(input.title, input.brief, input.mode);
    } finally {
      legacy.close();
    }

    const jobs = await openReviewJobStore(path);
    try {
      const failed = jobs.get("existing");
      assert.equal(failed.status, "failed");
      assert.deepEqual(jobs.cancel("existing"), failed);
      assert.deepEqual(jobs.retry("existing", "new-profile"), { id: "existing", status: "queued" });
      assert.deepEqual(jobs.cancel("existing"), { id: "existing", status: "cancelled" });
      assert.deepEqual(jobs.attempts("existing"), []);
      assert.equal(jobs.hasPending("new-profile"), false);
      assert.equal(jobs.cancel("unknown"), undefined);
    } finally {
      jobs.close();
    }
  });
});
