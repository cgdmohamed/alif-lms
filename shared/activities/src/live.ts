import type { ActivityConfig } from './answer-formats.js';
import type { ActivityKind, ParticipantMode } from './kinds.js';

/** Event names on the existing /ws hub. Payloads never contain answer specs. */
export const LIVE_ACTIVITY_EVENT = {
  LAUNCHED: 'live:activity:launched',
  CLOSED: 'live:activity:closed',
  SUMMARY: 'live:activity:summary',
} as const;

export type LiveActivityEventType =
  (typeof LIVE_ACTIVITY_EVENT)[keyof typeof LIVE_ACTIVITY_EVENT];

export interface LiveActivityInfo {
  sessionId: string;
  lessonId: string;
  launchId: string;
  kind: ActivityKind;
  mode: 'LIVE';
  participantMode: ParticipantMode;
  /** Frozen group label for GROUP executions; absent for individual activities. */
  groupKey?: string;
  launchedAt: string;
}

export interface LiveActivityLaunchView extends LiveActivityInfo {
  title: string;
  config: ActivityConfig;
  closedAt: string | null;
}

export interface LiveActivityGroupSummary {
  groupKey: string;
  /** Unique submitters recorded in this group; submissionCount counts attempts. */
  participantCount: number;
  submissionCount: number;
  correctCount: number;
}

export interface LiveActivitySummary extends LiveActivityInfo {
  /** Unique learners (or groups); submissionCount counts every attempt. */
  participantCount: number;
  submissionCount: number;
  gradedCount: number;
  correctCount: number;
  fullCorrectCount: number;
  partialCount: number;
  incorrectCount: number;
  unansweredCount: number;
  pendingCount: number;
  /** Populated for GROUP executions only. */
  groups: LiveActivityGroupSummary[];
}

export function isLiveActivityEventType(type: string): type is LiveActivityEventType {
  return Object.values(LIVE_ACTIVITY_EVENT).includes(type as LiveActivityEventType);
}
