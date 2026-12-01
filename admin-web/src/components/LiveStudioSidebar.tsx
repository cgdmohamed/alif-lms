import { useMemo, useState } from 'react';
import {
  Check,
  EyeOff,
  Hand,
  ListChecks,
  MessageCircle,
  Send,
  Trash2,
  UserRoundX,
  Users,
} from 'lucide-react';
import { formatTime } from '../api/client';
import type {
  LiveActivityLaunchView,
  LiveActivityLessonOption,
  LiveSession,
} from '../api/types';
import {
  Badge,
  Button,
  Empty,
  ErrorBanner,
  Input,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from './ui';
import {
  QUESTION_LABELS,
  QUESTION_TONES,
  ROLE_LABELS,
  useLiveParticipation,
} from './LiveParticipationPanel';

const TAB_CONTENT_CLASS = 'min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 text-sm';
const ROW_ACTION_CLASS = 'size-10';

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? '')
    .join('');
}

function TabButton({
  value,
  icon: Icon,
  label,
  hint,
  count = 0,
  tone = 'neutral',
  disabled = false,
}: {
  value: string;
  icon: typeof Users;
  label: string;
  hint: string;
  count?: number;
  tone?: string;
  disabled?: boolean;
}) {
  const announced = count > 0 ? `${hint}، ${count}` : hint;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <TabsTrigger
          value={value}
          disabled={disabled}
          aria-label={announced}
          className="relative flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-md px-1 py-0 text-xs leading-none"
        >
          <Icon className="size-5 shrink-0" aria-hidden />
          <span className="max-w-full break-words text-center text-[11px] leading-tight">
            {label}
          </span>
          {count > 0 && (
            <Badge
              tone={tone as 'neutral' | 'success' | 'info' | 'warning' | 'danger'}
              aria-hidden
              dir="ltr"
               className="absolute end-1 top-1 h-4 min-w-4 justify-center px-0.5 text-[10px] leading-none tabular-nums"
            >
              {count > 99 ? '99+' : count}
            </Badge>
          )}
        </TabsTrigger>
      </TooltipTrigger>
      <TooltipContent>{announced}</TooltipContent>
    </Tooltip>
  );
}

/** Interaction-only rail: participants, raised hands and questions. Settings live in a dialog. */
export function LiveStudioSidebar({
  session,
  canManage,
  busy,
  activityLessons = [],
  liveActivity = null,
  onLaunchActivity,
  onCloseActivity,
  activityBusy = false,
  activityError = null,
}: {
  session: LiveSession;
  canManage: boolean;
  busy: string | null;
  activityLessons?: LiveActivityLessonOption[];
  liveActivity?: LiveActivityLaunchView | null;
  onLaunchActivity?: (lessonId: string, groupKey?: string) => void;
  onCloseActivity?: () => void;
  activityBusy?: boolean;
  activityError?: string | null;
}) {
  const [groupKey, setGroupKey] = useState('');
  const needsGroupKey = activityLessons.some((lesson) => lesson.participantMode === 'GROUP');
  const participation = useLiveParticipation(session.id, canManage);
  const {
    attendance,
    hands,
    questions,
    answers,
    counts,
    loading,
    error,
    setAnswer,
    clearHand,
    removeParticipant,
    moderate,
  } = participation;

  const sortedQuestions = useMemo(
    () =>
      [...questions].sort((a, b) => {
        const aPending = a.status === 'PENDING' ? 0 : 1;
        const bPending = b.status === 'PENDING' ? 0 : 1;
        return aPending - bPending || Date.parse(b.createdAt) - Date.parse(a.createdAt);
      }),
    [questions],
  );

  return (
    <Tabs defaultValue="participants" dir="rtl" className="flex h-full min-h-0 w-full flex-col gap-0">
      <TabsList className="flex h-16 w-full max-w-none flex-nowrap items-stretch justify-between gap-0 rounded-none border-b bg-card p-1">
        <TabButton value="participants" icon={Users} label="المشاركون" hint="المشاركون" disabled={!canManage} />
        <TabButton
          value="activities"
          icon={ListChecks}
          label="الأنشطة"
          hint="الأنشطة المباشرة"
          disabled={!canManage || !onLaunchActivity}
        />
        <TabButton
          value="hands"
          icon={Hand}
          label="الأيدي"
          hint="الأيدي المرفوعة"
          count={counts.hands}
          tone="warning"
          disabled={!canManage}
        />
        <TabButton
          value="questions"
          icon={MessageCircle}
          label="الأسئلة"
          hint="الأسئلة والتعليقات"
          count={counts.pendingQuestions}
          tone="danger"
          disabled={!canManage}
        />
      </TabsList>

      {error && (
        <div className="shrink-0 px-3 pt-2" aria-live="polite">
          <ErrorBanner error={error} />
        </div>
      )}

      <TabsContent value="participants" className={TAB_CONTENT_CLASS}>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">الحضور</h3>
          <Badge tone="neutral">{counts.participants}</Badge>
        </div>
        {loading && !participation.summary ? (
          <p className="text-sm text-muted-foreground">جارٍ التحديث…</p>
        ) : attendance.length === 0 ? (
          <Empty>لا يوجد حضور بعد</Empty>
        ) : (
          <ul className="divide-y overflow-hidden rounded-xl bg-muted/30">
            {attendance.map((entry) => {
              const removable = canManage && entry.userId !== session.instructorId && !entry.removedAt;
              return (
                <li key={entry.userId} className="flex items-center gap-2 p-2.5">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                    {initials(entry.name)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{entry.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {ROLE_LABELS[entry.role] ?? entry.role} · {formatTime(entry.joinedAt)} ·{' '}
                      <span dir="ltr" className="tabular-nums">{entry.intervals.length}</span> اتصال
                    </p>
                  </div>
                  <Badge
                    tone={entry.removedAt ? 'danger' : entry.leftAt ? 'neutral' : 'success'}
                    className="shrink-0 px-2 py-0.5 text-xs"
                  >
                    {entry.removedAt ? 'مُزال' : entry.leftAt ? 'غادر' : 'داخل'}
                  </Badge>
                  {removable && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`إزالة ${entry.name} من اللقاء`}
                          disabled={busy !== null}
                          className={ROW_ACTION_CLASS}
                          onClick={() => void removeParticipant(entry)}
                        >
                          <UserRoundX className="size-4" aria-hidden />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>إزالة من اللقاء</TooltipContent>
                    </Tooltip>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </TabsContent>

      <TabsContent value="hands" className={TAB_CONTENT_CLASS}>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">الأيدي المرفوعة</h3>
          <Badge tone={counts.hands > 0 ? 'warning' : 'neutral'}>{counts.hands}</Badge>
        </div>
        {hands.length === 0 ? (
          <Empty>لا توجد أيدٍ مرفوعة</Empty>
        ) : (
          <ul className="divide-y overflow-hidden rounded-xl bg-muted/30">
            {hands.map((hand) => (
              <li key={hand.userId} className="flex items-center gap-2 p-2.5">
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                  {initials(hand.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{hand.name}</p>
                  <p className="text-xs text-muted-foreground" dir="ltr">
                    {formatTime(hand.raisedAt)}
                  </p>
                </div>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={`إنزال يد ${hand.name}`}
                      disabled={busy !== null}
                      className={ROW_ACTION_CLASS}
                      onClick={() => void clearHand(hand)}
                    >
                      <Check className="size-4" aria-hidden />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>إنزال اليد</TooltipContent>
                </Tooltip>
              </li>
            ))}
          </ul>
        )}
      </TabsContent>

      <TabsContent value="questions" className={TAB_CONTENT_CLASS}>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">الأسئلة والتعليقات</h3>
          <Badge tone={counts.pendingQuestions > 0 ? 'danger' : 'neutral'}>
            {counts.pendingQuestions} بانتظار
          </Badge>
        </div>
        {sortedQuestions.length === 0 ? (
          <Empty>لم تُرسل أسئلة بعد</Empty>
        ) : (
          <ul className="space-y-2">
            {sortedQuestions.map((question) => {
              const pending = question.status === 'PENDING';
              const answer = answers[question.id] ?? '';
              return (
                <li key={question.id} className="rounded-xl bg-muted/30 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium">{question.author.name}</span>
                    <div className="flex shrink-0 items-center gap-1">
                      <span className="text-xs text-muted-foreground" dir="ltr">
                        {formatTime(question.createdAt)}
                      </span>
                      <Badge tone={QUESTION_TONES[question.status]} className="px-2 py-0.5 text-xs">
                        {QUESTION_LABELS[question.status]}
                      </Badge>
                    </div>
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap text-sm">{question.body}</p>
                  {question.answer && (
                    <p className="mt-2 rounded-lg bg-primary/10 p-2 text-sm text-primary">
                      {question.answer}
                    </p>
                  )}
                  {question.status !== 'REMOVED' && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {pending && (
                        <Input
                          aria-label={`الإجابة على سؤال ${question.author.name}`}
                          className="h-10 min-w-0 flex-1 text-sm"
                          placeholder="اكتب الإجابة..."
                          value={answer}
                          onChange={(event) => setAnswer(question.id, event.target.value)}
                        />
                      )}
                      {pending && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              size="icon"
                              aria-label={`إرسال الإجابة إلى ${question.author.name}`}
                              disabled={busy !== null || !answer.trim()}
                              className={ROW_ACTION_CLASS}
                              onClick={() => void moderate(question, 'ANSWER')}
                            >
                              <Send className="size-4" aria-hidden />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>إرسال الإجابة</TooltipContent>
                        </Tooltip>
                      )}
                      {question.status !== 'HIDDEN' && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              aria-label={`إخفاء سؤال ${question.author.name}`}
                              disabled={busy !== null}
                              className={ROW_ACTION_CLASS}
                              onClick={() => void moderate(question, 'HIDE')}
                            >
                              <EyeOff className="size-4" aria-hidden />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>إخفاء</TooltipContent>
                        </Tooltip>
                      )}
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className={`${ROW_ACTION_CLASS} text-destructive`}
                            aria-label={`حذف سؤال ${question.author.name}`}
                            disabled={busy !== null}
                            onClick={() => void moderate(question, 'REMOVE')}
                          >
                            <Trash2 className="size-4" aria-hidden />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>حذف</TooltipContent>
                      </Tooltip>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </TabsContent>

      <TabsContent value="activities" className={TAB_CONTENT_CLASS}>
        <div className="mb-3 space-y-2">
          {activityError ? <ErrorBanner error={activityError} /> : null}
          {needsGroupKey ? (
            <Input
              value={groupKey}
              onChange={(event) => setGroupKey(event.target.value)}
              placeholder="مفتاح المجموعة (مطلوب للأنشطة الجماعية)"
              aria-label="مفتاح المجموعة"
            />
          ) : null}
          {liveActivity && !liveActivity.closedAt ? (
            <div className="rounded-xl bg-primary/10 p-3 text-sm">
              <p className="font-semibold text-primary">{liveActivity.title}</p>
              {liveActivity.summary ? (
                <>
                  <p className="mt-1 text-xs text-muted-foreground">
                    المشاركون: {liveActivity.summary.participantCount} · الإرسال:{' '}
                    {liveActivity.summary.submissionCount} · التصحيح:{' '}
                    {liveActivity.summary.gradedCount} · كامل:{' '}
                    {liveActivity.summary.fullCorrectCount}
                  </p>
                  {liveActivity.summary.groups.length > 0 ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {liveActivity.summary.groups
                        .map((group) => `${group.groupKey}: ${group.participantCount}`)
                        .join(' · ')}
                    </p>
                  ) : null}
                </>
              ) : null}
              {onCloseActivity ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  disabled={activityBusy}
                  onClick={onCloseActivity}
                >
                  إنهاء النشاط
                </Button>
              ) : null}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              اختر نشاطاً من أنشطة المادة لإطلاقه على شاشة البث.
            </p>
          )}
        </div>
        {activityLessons.length === 0 ? (
          <Empty>لا توجد أنشطة معرّفة لهذه المادة</Empty>
        ) : (
          <ul className="space-y-2">
            {activityLessons.map((lesson) => (
              <li
                key={lesson.lessonId}
                className="flex items-center justify-between gap-2 rounded-xl bg-muted/30 p-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{lesson.title}</p>
                  <p className="text-xs text-muted-foreground" dir="ltr">
                    {lesson.kind}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label={`إطلاق نشاط ${lesson.title}`}
                  disabled={activityBusy || !onLaunchActivity}
                  onClick={() =>
                    onLaunchActivity?.(
                      lesson.lessonId,
                      lesson.participantMode === 'GROUP' ? groupKey.trim() || undefined : undefined,
                    )
                  }
                >
                  إطلاق
                </Button>
              </li>
            ))}
          </ul>
        )}
      </TabsContent>
    </Tabs>
  );
}
