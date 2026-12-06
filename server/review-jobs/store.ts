import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import type { ReviewVersion } from "../../src/common/features/requirement-review/types.ts";
import type {
  InitialReviewAttemptError, InitialReviewAttemptErrorCode, InitialReviewAttemptUsage,
  InitialReviewJob, InitialReviewJobAttempt, InitialReviewJobInput, InitialReviewJobStage,
} from "../../src/common/features/requirement-review/services/initial-review-job-contract.ts";

export const REVIEW_JOB_LEASE_MS = 15_000;
const DATABASE_LOCK_TIMEOUT_MS = 5000;
const NOW_MS = "CAST(unixepoch('subsec') * 1000 AS INTEGER)";
const INTERRUPTION_MESSAGE = "评审执行器在此阶段完成前停止。";
const CANCELLATION_MESSAGE = "评审任务已手动停止。";

export class ReviewJobConflictError extends Error {}

type StoredJob = { id: string; profile_key: string | null } & InitialReviewJobInput & (
  | { status: "queued" }
  | { status: "running"; stage: InitialReviewJobStage }
  | { status: "succeeded"; version: string }
  | { status: "failed"; error: string }
  | { status: "cancelled" }
);

interface StoredAttempt {
  id: number;
  stage: InitialReviewJobStage;
  status: InitialReviewJobAttempt["status"];
  started_at: number;
  finished_at: number | null;
  duration_ms: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  error_code: InitialReviewAttemptErrorCode | null;
  error_message: string | null;
}

interface AttemptMeasurement {
  attemptId: number;
  durationMs: number;
  usage: InitialReviewAttemptUsage | null;
}

function snapshot(row: StoredJob): InitialReviewJob {
  const { id, status } = row;
  switch (status) {
    case "queued":
    case "cancelled": return { id, status };
    case "running": return { id, status, stage: row.stage };
    case "succeeded": return { id, status, version: JSON.parse(row.version) as ReviewVersion };
    case "failed": return { id, status, error: row.error };
  }
}

function attemptSnapshot(row: StoredAttempt): InitialReviewJobAttempt {
  return {
    id: row.id,
    stage: row.stage,
    status: row.status,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    durationMs: row.duration_ms,
    usage: row.input_tokens !== null && row.output_tokens !== null
      ? { inputTokens: row.input_tokens, outputTokens: row.output_tokens }
      : null,
    error: row.error_code !== null && row.error_message !== null
      ? { code: row.error_code, message: row.error_message }
      : null,
  };
}

function writeTransaction<T>(database: DatabaseSync, write: () => T): T {
  database.exec("BEGIN IMMEDIATE");
  try {
    const result = write();
    database.exec("COMMIT");
    return result;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

async function enableWriteAheadLogging(database: DatabaseSync): Promise<void> {
  const deadline = Date.now() + DATABASE_LOCK_TIMEOUT_MS;
  while (true) {
    try {
      database.exec("PRAGMA journal_mode = WAL");
      return;
    } catch (error) {
      // Concurrent opens can hit SQLITE_BUSY while the journal mode is first changed.
      if (!(error instanceof Error) || !("errcode" in error) || error.errcode !== 5 || Date.now() >= deadline) throw error;
      await delay(50);
    }
  }
}

function migrate(database: DatabaseSync): void {
  // The jobs table CHECK changes without rewriting the attempts table that references it.
  database.exec("PRAGMA foreign_keys = OFF");
  try {
    writeTransaction(database, () => {
      const { user_version } = database.prepare("PRAGMA user_version").get() as { user_version: number };
      if (user_version >= 1) return;
      upgradeSchema(database);
      if (database.prepare("PRAGMA foreign_key_check(initial_review_job_attempts)").get()) {
        throw new Error("评审任务迁移后的尝试记录外键校验失败。");
      }
      database.exec("PRAGMA user_version = 1");
    });
  } finally {
    database.exec("PRAGMA foreign_keys = ON");
  }
}

function upgradeSchema(database: DatabaseSync): void {
  const tableInfo = database.prepare("PRAGMA table_info(initial_review_jobs)").all() as { name: string }[];
  const columns = new Set(tableInfo.map(({ name }) => name));
  const jobTable = columns.size ? "initial_review_jobs_new" : "initial_review_jobs";
  database.exec(`
    CREATE TABLE ${jobTable} (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      brief TEXT NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('independent', 'self-review')),
      worker_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
      stage TEXT CHECK (stage IN ('analyzing', 'self-reviewing', 'reviewing')),
      version TEXT,
      error TEXT,
      idempotency_key TEXT,
      profile_key TEXT,
      lease_until INTEGER
    ) STRICT;
  `);

  if (columns.size) {
    for (const [name, type] of [["idempotency_key", "TEXT"], ["profile_key", "TEXT"], ["lease_until", "INTEGER"]]) {
      if (!columns.has(name)) database.exec(`ALTER TABLE initial_review_jobs ADD COLUMN ${name} ${type}`);
    }
    if (!columns.has("profile_key")) {
      database.prepare(`
        UPDATE initial_review_jobs SET status = 'failed', stage = NULL, worker_id = '', error = ?
        WHERE status IN ('queued', 'running') AND profile_key IS NULL
      `).run("评审任务随本机服务升级中断，请重试。");
    }
    const fields = "rowid, id, title, brief, mode, worker_id, status, stage, version, error, idempotency_key, profile_key, lease_until";
    database.exec(`
      INSERT INTO initial_review_jobs_new (${fields}) SELECT ${fields} FROM initial_review_jobs;
      DROP TABLE initial_review_jobs;
      ALTER TABLE initial_review_jobs_new RENAME TO initial_review_jobs;
    `);
  }
  database.exec(`
    CREATE INDEX IF NOT EXISTS initial_review_jobs_worker_status
      ON initial_review_jobs(worker_id, status);
    CREATE INDEX IF NOT EXISTS initial_review_jobs_profile_status
      ON initial_review_jobs(profile_key, status, lease_until);
    CREATE UNIQUE INDEX IF NOT EXISTS initial_review_jobs_idempotency_key
      ON initial_review_jobs(idempotency_key);
    CREATE TABLE IF NOT EXISTS initial_review_job_attempts (
      id INTEGER PRIMARY KEY,
      job_id TEXT NOT NULL REFERENCES initial_review_jobs(id),
      worker_id TEXT NOT NULL,
      stage TEXT NOT NULL CHECK (stage IN ('analyzing', 'self-reviewing', 'reviewing')),
      status TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'failed', 'interrupted')),
      started_at INTEGER NOT NULL,
      finished_at INTEGER,
      duration_ms INTEGER CHECK (duration_ms >= 0),
      input_tokens INTEGER CHECK (input_tokens >= 0),
      output_tokens INTEGER CHECK (output_tokens >= 0),
      error_code TEXT CHECK (error_code IN ('timeout', 'http', 'connection', 'response', 'invalid-output', 'interrupted')),
      error_message TEXT
    ) STRICT;
    CREATE INDEX IF NOT EXISTS initial_review_job_attempts_history
      ON initial_review_job_attempts(job_id, started_at, id);
    CREATE UNIQUE INDEX IF NOT EXISTS initial_review_job_attempts_running
      ON initial_review_job_attempts(job_id) WHERE status = 'running';
  `);
}

export async function openReviewJobStore(databasePath: string) {
  const { DatabaseSync } = await import("node:sqlite");
  await mkdir(dirname(databasePath), { recursive: true, mode: 0o700 });
  const database = new DatabaseSync(databasePath);

  try {
    database.exec(`PRAGMA busy_timeout = ${DATABASE_LOCK_TIMEOUT_MS}`);
    await enableWriteAheadLogging(database);
    migrate(database);

    const snapshotColumns = "id, title, brief, mode, profile_key, status, stage, version, error";
    const insert = database.prepare(`
      INSERT INTO initial_review_jobs (id, title, brief, mode, worker_id, status, profile_key, idempotency_key)
      VALUES (?, ?, ?, ?, '', 'queued', ?, ?)
      ON CONFLICT(idempotency_key) DO NOTHING
    `);
    const read = database.prepare(`
      SELECT ${snapshotColumns} FROM initial_review_jobs WHERE id = ?
    `);
    const readByKey = database.prepare(`
      SELECT ${snapshotColumns} FROM initial_review_jobs WHERE idempotency_key = ?
    `);
    const retryJob = database.prepare(`
      UPDATE initial_review_jobs
      SET status = 'queued', stage = NULL, worker_id = '', lease_until = NULL, error = NULL, profile_key = ?
      WHERE id = ? AND status = 'failed' AND (profile_key IS NULL OR profile_key = ?)
    `);
    const cancelJob = database.prepare(`
      UPDATE initial_review_jobs
      SET status = 'cancelled', stage = NULL, worker_id = '', lease_until = NULL, error = NULL
      WHERE id = ? AND status IN ('queued', 'running')
    `);
    const pending = database.prepare(`
      SELECT 1 FROM initial_review_jobs WHERE profile_key = ? AND status IN ('queued', 'running') LIMIT 1
    `);
    const claim = database.prepare(`
      UPDATE initial_review_jobs
      SET status = 'running', worker_id = ?, lease_until = ${NOW_MS} + ${REVIEW_JOB_LEASE_MS}, stage = CASE
        WHEN mode = 'self-review' THEN 'self-reviewing'
        WHEN version IS NOT NULL THEN 'reviewing'
        ELSE 'analyzing'
      END
      WHERE rowid = (
        SELECT rowid FROM initial_review_jobs WHERE profile_key = ? AND (
          status = 'queued' OR (status = 'running' AND lease_until <= ${NOW_MS})
        ) ORDER BY rowid LIMIT 1
      )
      RETURNING id, title, brief, mode, version
    `);
    const renewLease = database.prepare(`
      UPDATE initial_review_jobs SET lease_until = ${NOW_MS} + ${REVIEW_JOB_LEASE_MS}
      WHERE id = ? AND worker_id = ? AND status = 'running' AND lease_until > ${NOW_MS}
    `);
    const jobExists = database.prepare("SELECT 1 FROM initial_review_jobs WHERE id = ?");
    const readAttempts = database.prepare(`
      SELECT id, stage, status, started_at, finished_at, duration_ms, input_tokens, output_tokens, error_code, error_message
      FROM initial_review_job_attempts WHERE job_id = ? ORDER BY started_at, id
    `);
    const startAttempt = database.prepare(`
      INSERT INTO initial_review_job_attempts (job_id, worker_id, stage, status, started_at)
      SELECT id, worker_id, stage, 'running', ${NOW_MS} FROM initial_review_jobs
      WHERE id = ? AND worker_id = ? AND status = 'running' AND stage = ? AND lease_until > ${NOW_MS}
      ON CONFLICT DO NOTHING
      RETURNING id
    `);
    const ownsAttempt = `EXISTS (
      SELECT 1 FROM initial_review_job_attempts
      WHERE id = ? AND job_id = initial_review_jobs.id AND worker_id = initial_review_jobs.worker_id
        AND stage = initial_review_jobs.stage AND status = 'running'
    )`;
    const saveDraft = database.prepare(`
      UPDATE initial_review_jobs SET stage = 'reviewing', version = ?
      WHERE id = ? AND worker_id = ? AND status = 'running' AND stage = 'analyzing'
        AND lease_until > ${NOW_MS} AND ${ownsAttempt}
    `);
    const saveResult = database.prepare(`
      UPDATE initial_review_jobs SET status = 'succeeded', stage = NULL, worker_id = '', lease_until = NULL, version = ?
      WHERE id = ? AND worker_id = ? AND status = 'running' AND stage IN ('reviewing', 'self-reviewing')
        AND lease_until > ${NOW_MS} AND ${ownsAttempt}
    `);
    const saveError = database.prepare(`
      UPDATE initial_review_jobs SET status = 'failed', stage = NULL, worker_id = '', lease_until = NULL, error = ?
      WHERE id = ? AND worker_id = ? AND status = 'running'
        AND lease_until > ${NOW_MS} AND ${ownsAttempt}
    `);
    const finishAttempt = database.prepare(`
      UPDATE initial_review_job_attempts SET status = ?, finished_at = MAX(started_at, ${NOW_MS}),
        duration_ms = ?, input_tokens = ?, output_tokens = ?, error_code = ?, error_message = ?
      WHERE id = ? AND status = 'running'
    `);
    const interruptAttemptsForJob = database.prepare(`
      UPDATE initial_review_job_attempts SET status = 'interrupted', finished_at = MAX(started_at, ${NOW_MS}),
        error_code = 'interrupted', error_message = ?
      WHERE job_id = ? AND status = 'running'
    `);
    const interruptAttemptsForWorker = database.prepare(`
      UPDATE initial_review_job_attempts SET status = 'interrupted', finished_at = MAX(started_at, ${NOW_MS}),
        error_code = 'interrupted', error_message = ?
      WHERE worker_id = ? AND status = 'running'
    `);
    const release = database.prepare(`
      UPDATE initial_review_jobs SET status = 'queued', stage = NULL, worker_id = '', lease_until = NULL
      WHERE worker_id = ? AND status = 'running'
    `);

    function finishStage(updateJob: () => boolean, measurement: AttemptMeasurement, error?: InitialReviewAttemptError): boolean {
      return writeTransaction(database, () => {
        if (!updateJob()) return false;
        const { attemptId, durationMs, usage } = measurement;
        const recorded = finishAttempt.run(error ? "failed" : "succeeded", durationMs,
          usage?.inputTokens ?? null, usage?.outputTokens ?? null, error?.code ?? null, error?.message ?? null, attemptId);
        if (!recorded.changes) throw new Error("无法记录评审阶段结果。");
        return true;
      });
    }

    return {
      enqueue(input: InitialReviewJobInput, profileKey: string, idempotencyKey?: string): InitialReviewJob {
        const id = randomUUID();
        if (insert.run(id, input.title, input.brief, input.mode, profileKey, idempotencyKey ?? null).changes) {
          return { id, status: "queued" };
        }
        const existing = readByKey.get(idempotencyKey ?? null) as StoredJob | undefined;
        if (!existing || existing.profile_key !== profileKey || existing.title !== input.title ||
          existing.brief !== input.brief || existing.mode !== input.mode) {
          throw new ReviewJobConflictError("该幂等键已用于其他评审提交。");
        }
        return snapshot(existing);
      },
      get(id: string): InitialReviewJob | undefined {
        const row = read.get(id) as StoredJob | undefined;
        return row ? snapshot(row) : undefined;
      },
      attempts(id: string): InitialReviewJobAttempt[] | undefined {
        if (!jobExists.get(id)) return undefined;
        return (readAttempts.all(id) as unknown as StoredAttempt[]).map(attemptSnapshot);
      },
      retry(id: string, profileKey: string): InitialReviewJob | undefined {
        if (retryJob.run(profileKey, id, profileKey).changes) return { id, status: "queued" };
        const row = read.get(id) as StoredJob | undefined;
        if (row?.profile_key && row.profile_key !== profileKey) {
          throw new ReviewJobConflictError("请使用最初提交任务的本机中转配置重试。");
        }
        return row ? snapshot(row) : undefined;
      },
      cancel(id: string): InitialReviewJob | undefined {
        return writeTransaction(database, () => {
          if (cancelJob.run(id).changes) interruptAttemptsForJob.run(CANCELLATION_MESSAGE, id);
          const row = read.get(id) as StoredJob | undefined;
          return row ? snapshot(row) : undefined;
        });
      },
      hasPending(profileKey: string): boolean {
        return pending.get(profileKey) !== undefined;
      },
      claimNext(workerId: string, profileKey: string): ({ id: string; checkpoint?: ReviewVersion } & InitialReviewJobInput) | undefined {
        return writeTransaction(database, () => {
          const row = claim.get(workerId, profileKey) as ({ id: string; version: string | null } & InitialReviewJobInput) | undefined;
          if (!row) return undefined;
          const { version, ...job } = row;
          interruptAttemptsForJob.run(INTERRUPTION_MESSAGE, job.id);
          return version === null || job.mode !== "independent" ? job : { ...job, checkpoint: JSON.parse(version) as ReviewVersion };
        });
      },
      renew(id: string, workerId: string): boolean {
        return Boolean(renewLease.run(id, workerId).changes);
      },
      beginAttempt(id: string, workerId: string, stage: InitialReviewJobStage): number | undefined {
        return (startAttempt.get(id, workerId, stage) as { id: number } | undefined)?.id;
      },
      saveDraftForReview(id: string, workerId: string, version: ReviewVersion, measurement: AttemptMeasurement): boolean {
        return finishStage(() => Boolean(saveDraft.run(JSON.stringify(version), id, workerId, measurement.attemptId).changes), measurement);
      },
      succeed(id: string, workerId: string, version: ReviewVersion, measurement: AttemptMeasurement): boolean {
        return finishStage(() => Boolean(saveResult.run(JSON.stringify(version), id, workerId, measurement.attemptId).changes), measurement);
      },
      fail(id: string, workerId: string, error: InitialReviewAttemptError, measurement: AttemptMeasurement): boolean {
        return finishStage(() => Boolean(saveError.run(error.message, id, workerId, measurement.attemptId).changes), measurement, error);
      },
      releaseWorker(workerId: string): void {
        writeTransaction(database, () => {
          interruptAttemptsForWorker.run(INTERRUPTION_MESSAGE, workerId);
          release.run(workerId);
        });
      },
      close(): void {
        database.close();
      },
    };
  } catch (error) {
    database.close();
    throw error;
  }
}
