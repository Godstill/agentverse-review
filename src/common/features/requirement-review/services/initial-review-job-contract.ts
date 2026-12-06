import type { InitialReviewMode, ReviewVersion } from "../types";

export const INITIAL_REVIEW_JOBS_PATH = "/api/review-jobs";

export interface InitialReviewJobInput {
  title: string;
  brief: string;
  mode: InitialReviewMode;
}

export type InitialReviewJobStage = "analyzing" | "self-reviewing" | "reviewing";

export type InitialReviewAttemptErrorCode = "timeout" | "http" | "connection" | "response" | "invalid-output" | "interrupted";

export interface InitialReviewAttemptError {
  code: InitialReviewAttemptErrorCode;
  message: string;
}

export interface InitialReviewAttemptUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface InitialReviewJobAttempt {
  id: number;
  stage: InitialReviewJobStage;
  status: "running" | "succeeded" | "failed" | "interrupted";
  startedAt: number;
  finishedAt: number | null;
  durationMs: number | null;
  usage: InitialReviewAttemptUsage | null;
  error: InitialReviewAttemptError | null;
}

export interface InitialReviewJobAttemptReport {
  jobId: string;
  attempts: InitialReviewJobAttempt[];
}

export type InitialReviewJob = { id: string } & (
  | { status: "queued" }
  | { status: "running"; stage: InitialReviewJobStage }
  | { status: "cancelled" }
  | { status: "succeeded"; version: ReviewVersion }
  | { status: "failed"; error: string }
);
