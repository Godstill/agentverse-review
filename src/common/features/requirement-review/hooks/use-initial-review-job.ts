import { useEffect, useState } from "react";
import { fetchInitialReviewJob, InitialReviewJobRequestError } from "../services/initial-review-job-client";
import type { InitialReviewJob } from "../services/initial-review-job-contract";

const POLL_INTERVAL_MS = 750;
const QUERY_TIMEOUT_MS = 10000;
const MAX_CONSECUTIVE_QUERY_FAILURES = 3;

type QueryResult = { jobId: string; attempt: number } & (
  | { snapshot: InitialReviewJob; error?: undefined }
  | { snapshot?: undefined; error: string }
);

export function useInitialReviewJob(jobId?: string) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<QueryResult>();
  const current = result?.jobId === jobId && result?.attempt === attempt ? result : undefined;

  useEffect(() => {
    if (!jobId) return;
    const id = jobId;
    let disposed = false;
    let failures = 0;
    let nextPoll: ReturnType<typeof setTimeout> | undefined;
    let currentRequest: AbortController | undefined;

    async function poll() {
      const request = new AbortController();
      currentRequest = request;
      const timeout = setTimeout(() => request.abort(), QUERY_TIMEOUT_MS);
      try {
        const snapshot = await fetchInitialReviewJob(id, request.signal);
        if (disposed) return;
        failures = 0;
        setResult({ jobId: id, attempt, snapshot });
        if (snapshot.status === "queued" || snapshot.status === "running") {
          nextPoll = setTimeout(poll, POLL_INTERVAL_MS);
        }
      } catch (failure) {
        if (disposed) return;
        failures += 1;
        if (failure instanceof InitialReviewJobRequestError && failure.retryable && failures < MAX_CONSECUTIVE_QUERY_FAILURES) {
          nextPoll = setTimeout(poll, POLL_INTERVAL_MS);
        } else {
          setResult({ jobId: id, attempt, error: failure instanceof Error ? failure.message : "无法查询后台评审任务。" });
        }
      } finally {
        clearTimeout(timeout);
        currentRequest = undefined;
      }
    }

    void poll();
    return () => {
      disposed = true;
      clearTimeout(nextPoll);
      currentRequest?.abort();
    };
  }, [jobId, attempt]);

  const refresh = () => setAttempt((previous) => previous + 1);
  return {
    snapshot: current?.snapshot,
    queryError: current?.error,
    refresh,
    retryQuery: current?.error ? refresh : undefined,
  };
}
