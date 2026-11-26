import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import { errorText } from './ui';
import type {
  LiveAttendanceEntry,
  LiveHand,
  LiveQuestion,
  LiveQuestionStatus,
  LiveSessionSummary,
} from '../api/types';

export const QUESTION_LABELS: Record<LiveQuestionStatus, string> = {
  PENDING: 'بانتظار الإجابة',
  ANSWERED: 'تمت الإجابة',
  HIDDEN: 'مخفي',
  REMOVED: 'محذوف',
};

export const QUESTION_TONES: Record<
  LiveQuestionStatus,
  'warning' | 'success' | 'neutral' | 'danger'
> = {
  PENDING: 'warning',
  ANSWERED: 'success',
  HIDDEN: 'neutral',
  REMOVED: 'danger',
};

export const ROLE_LABELS: Record<string, string> = {
  HOST: 'محاضر',
  COHOST: 'مساعد',
  LEARNER: 'مشارك',
};

export type LiveParticipationCounts = {
  participants: number;
  hosts: number;
  learners: number;
  hands: number;
  pendingQuestions: number;
};

export type LiveParticipationController = {
  summary: LiveSessionSummary | null;
  attendance: LiveAttendanceEntry[];
  hands: LiveHand[];
  questions: LiveQuestion[];
  answers: Record<string, string>;
  counts: LiveParticipationCounts;
  loading: boolean;
  error: string | null;
  busy: string | null;
  setAnswer: (questionId: string, value: string) => void;
  clearHand: (hand: LiveHand) => Promise<void>;
  removeParticipant: (entry: LiveAttendanceEntry) => Promise<void>;
  moderate: (question: LiveQuestion, action: 'ANSWER' | 'HIDE' | 'REMOVE') => Promise<void>;
};

/** Polls the moderator endpoints once and shares live counters with the studio tabs. */
export function useLiveParticipation(sessionId: string, enabled = true): LiveParticipationController {
  const [summary, setSummary] = useState<LiveSessionSummary | null>(null);
  const [attendance, setAttendance] = useState<LiveAttendanceEntry[]>([]);
  const [hands, setHands] = useState<LiveHand[]>([]);
  const [questions, setQuestions] = useState<LiveQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(enabled);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!enabled) return;
    const settle = async <T,>(promise: Promise<T>, fallback: T): Promise<T> => {
      try {
        return await promise;
      } catch (err) {
        setError(errorText(err));
        return fallback;
      }
    };
    const [nextSummary, nextAttendance, nextHands, nextQuestions] = await Promise.all([
      settle(api<LiveSessionSummary>(`/live/sessions/${sessionId}/summary`), null),
      settle(api<LiveAttendanceEntry[]>(`/live/sessions/${sessionId}/attendance`), []),
      settle(api<LiveHand[]>(`/live/sessions/${sessionId}/hands`), []),
      settle(api<LiveQuestion[]>(`/live/sessions/${sessionId}/questions?limit=50`), []),
    ]);
    setSummary(nextSummary);
    setAttendance(nextAttendance);
    setHands(nextHands);
    setQuestions(nextQuestions);
    setLoading(false);
  }, [enabled, sessionId]);

  useEffect(() => {
    setLoading(enabled);
    setError(null);
    if (!enabled) {
      setSummary(null);
      setAttendance([]);
      setHands([]);
      setQuestions([]);
      return;
    }
    void load();
    const timer = window.setInterval(() => void load(), 10_000);
    return () => window.clearInterval(timer);
  }, [enabled, load]);

  const counts = useMemo<LiveParticipationCounts>(() => {
    const hosts = summary?.participants
      .filter((row) => row.role !== 'LEARNER')
      .reduce((total, row) => total + row.count, 0) ?? 0;
    const learners = summary?.participants
      .filter((row) => row.role === 'LEARNER')
      .reduce((total, row) => total + row.count, 0) ?? 0;
    const pendingQuestions = summary?.questions
      .filter((row) => row.status === 'PENDING')
      .reduce((total, row) => total + row.count, 0) ?? questions.filter((q) => q.status === 'PENDING').length;
    const activeAttendance = attendance.filter((row) => !row.leftAt && !row.removedAt).length;
    return {
      participants: hosts + learners || activeAttendance,
      hosts,
      learners,
      hands: summary?.openHands ?? hands.length,
      pendingQuestions,
    };
  }, [attendance, hands.length, questions, summary]);

  const setAnswer = useCallback((questionId: string, value: string) => {
    setAnswers((current) => ({ ...current, [questionId]: value }));
  }, []);

  const clearHand = useCallback(
    async (hand: LiveHand) => {
      setBusy(`hand:${hand.userId}`);
      setError(null);
      try {
        await api(`/live/sessions/${sessionId}/hands/${hand.userId}`, { method: 'DELETE' });
        await load();
      } catch (err) {
        setError(errorText(err));
      } finally {
        setBusy(null);
      }
    },
    [load, sessionId],
  );

  const removeParticipant = useCallback(
    async (entry: LiveAttendanceEntry) => {
      setBusy(`participant:${entry.userId}`);
      setError(null);
      try {
        await api(`/live/sessions/${sessionId}/participants/${entry.userId}/remove`, {
          method: 'POST',
          body: {},
        });
        await load();
      } catch (err) {
        setError(errorText(err));
      } finally {
        setBusy(null);
      }
    },
    [load, sessionId],
  );

  const moderate = useCallback(
    async (question: LiveQuestion, action: 'ANSWER' | 'HIDE' | 'REMOVE') => {
      const answer = answers[question.id]?.trim() ?? '';
      if (action === 'ANSWER' && !answer) {
        setError('اكتب الإجابة قبل الإرسال.');
        return;
      }
      setBusy(`question:${question.id}`);
      setError(null);
      try {
        await api(`/live/sessions/${sessionId}/questions/${question.id}`, {
          method: 'PATCH',
          body: action === 'ANSWER' ? { action, answer } : { action },
        });
        setAnswers((current) => ({ ...current, [question.id]: '' }));
        await load();
      } catch (err) {
        setError(errorText(err));
      } finally {
        setBusy(null);
      }
    },
    [answers, load, sessionId],
  );

  return {
    summary,
    attendance,
    hands,
    questions,
    answers,
    counts,
    loading,
    error,
    busy,
    setAnswer,
    clearHand,
    removeParticipant,
    moderate,
  };
}
