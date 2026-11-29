import type { ActivityConfig, LiveActivitySummary } from '@alif/activities';
import { useEffect, type MutableRefObject } from 'react';

export const ACTIVITY_CANVAS_WIDTH = 1920;
export const ACTIVITY_CANVAS_HEIGHT = 1080;

const KIND_TITLES: Record<ActivityConfig['kind'], string> = {
  SINGLE_CHOICE: 'اختر إجابة واحدة',
  MULTIPLE_CHOICE: 'اختر كل الإجابات الصحيحة',
  TRUE_FALSE: 'صح أم خطأ',
  CROSSWORD: 'الكلمات المتقاطعة',
  WORD_SEARCH: 'البحث عن الكلمات',
  MATCHING: 'المطابقة',
  ORDERING: 'ترتيب العناصر',
  FILL_IN_THE_BLANKS: 'املأ الفراغات',
  POLL: 'استطلاع رأي',
  OPEN: 'سؤال مفتوح',
};

function linesOf(config: ActivityConfig): string[] {
  switch (config.kind) {
    case 'SINGLE_CHOICE':
    case 'MULTIPLE_CHOICE':
    case 'POLL':
      return config.options.map((option, index) => `${index + 1}. ${option}`);
    case 'TRUE_FALSE':
      return ['صح', 'خطأ'];
    case 'CROSSWORD':
      return config.clues.map((clue) => `${clue.clue || 'كلمة'} (${clue.length})`);
    case 'WORD_SEARCH':
      return config.targets.map((target) => target.label);
    case 'MATCHING':
      return config.left.map((left) => `${left} ← ?`);
    case 'ORDERING':
      return config.items.map((item, index) => `${index + 1}. ${item}`);
    case 'FILL_IN_THE_BLANKS':
      return config.blankIds.map((id, index) => `${index + 1}. ${id}`);
    case 'OPEN':
      return ['اكتب إجابتك في التطبيق'];
  }
}

function countdown(config: ActivityConfig, launchedAt?: string): string | null {
  if (!config.timeLimitSeconds) return null;
  const started = launchedAt ? Date.parse(launchedAt) : Date.now();
  const elapsed = Number.isFinite(started) ? Math.max(0, Math.floor((Date.now() - started) / 1000)) : 0;
  const remaining = Math.max(0, config.timeLimitSeconds - elapsed);
  const minutes = Math.floor(remaining / 60);
  const seconds = remaining % 60;
  return `الوقت المتبقي: ${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function summaryLines(summary: LiveActivitySummary): string[] {
  return [
    `المشاركون: ${summary.participantCount} · الإرسالات: ${summary.submissionCount}`,
    `المصحّح: ${summary.gradedCount} · كامل: ${summary.fullCorrectCount} · جزئي: ${summary.partialCount}`,
    `غير صحيح: ${summary.incorrectCount} · بانتظار التصحيح: ${summary.pendingCount}`,
    ...summary.groups
      .slice(0, 4)
      .map((group) => `${group.groupKey}: ${group.participantCount} مشارك / ${group.submissionCount} إرسال`),
  ];
}

function drawGrid(
  context: CanvasRenderingContext2D,
  grid: string[][],
  x: number,
  y: number,
  cell: number,
) {
  context.save();
  context.direction = 'ltr';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.font = `bold ${Math.round(cell * 0.5)}px sans-serif`;
  grid.forEach((row, rowIndex) => {
    row.forEach((value, colIndex) => {
      const left = x + colIndex * cell;
      const top = y + rowIndex * cell;
      context.fillStyle = '#ffffff';
      context.fillRect(left, top, cell - 4, cell - 4);
      context.strokeStyle = '#94a3b8';
      context.strokeRect(left, top, cell - 4, cell - 4);
      if (value) {
        context.fillStyle = '#4338F2';
        context.fillText(value.toUpperCase(), left + (cell - 4) / 2, top + cell / 2);
      }
    });
  });
  context.restore();
}

/**
 * Answer-free projection of a launched activity. It draws the real public
 * content, countdown and approved aggregate results into the same fixed 1080p
 * canvas contract as the whiteboard so the existing ScreenShare slot (and
 * therefore the recording) shows it automatically.
 */
export function ActivityBroadcaster({
  canvasRef,
  config,
  title,
  launchedAt,
  summary,
}: {
  canvasRef: MutableRefObject<HTMLCanvasElement | null>;
  config: ActivityConfig;
  title: string;
  launchedAt?: string;
  summary?: LiveActivitySummary;
}) {
  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;

    const draw = () => {
      const width = canvas.width;
      const height = canvas.height;
      context.direction = 'rtl';
      context.textAlign = 'right';
      context.textBaseline = 'top';
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, width, height);
      context.fillStyle = '#4338F2';
      context.fillRect(0, 0, 18, height);

      context.fillStyle = '#1f2937';
      context.font = 'bold 64px sans-serif';
      context.fillText(title, width - 100, 70, width - 200);
      context.fillStyle = '#15803D';
      context.font = '48px sans-serif';
      context.fillText(KIND_TITLES[config.kind], width - 100, 160, width - 200);

      const clock = countdown(config, launchedAt);
      if (clock) {
        context.fillStyle = '#9a3412';
        context.font = 'bold 44px sans-serif';
        context.textAlign = 'left';
        context.fillText(clock, 80, 80, 700);
        context.textAlign = 'right';
      }

      const grid = config.kind === 'CROSSWORD' || config.kind === 'WORD_SEARCH' ? config.grid : null;
      if (grid) {
        const cell = Math.min(78, Math.floor(620 / grid[0].length), Math.floor(520 / grid.length));
        drawGrid(context, grid, 100, 300, cell);
      }

      context.fillStyle = '#1f2937';
      context.font = '40px sans-serif';
      linesOf(config).forEach((line, index) => {
        const y = 300 + index * 76;
        if (y > height - 250) return;
        context.fillText(line, width - 120, y, width - 240);
      });

      if (summary) {
        const lines = summaryLines(summary);
        const top = height - 60 - lines.length * 46;
        context.fillStyle = '#eff6ff';
        context.fillRect(60, top - 24, width - 120, lines.length * 46 + 32);
        context.fillStyle = '#1e3a8a';
        context.font = 'bold 34px sans-serif';
        lines.forEach((line, index) => {
          context.fillText(line, width - 100, top + index * 46, width - 220);
        });
      }
    };

    draw();
    if (!config.timeLimitSeconds) return;
    const timer = setInterval(draw, 1000);
    return () => clearInterval(timer);
  }, [canvasRef, config, title, launchedAt, summary]);

  return (
    <canvas
      ref={canvasRef}
      width={ACTIVITY_CANVAS_WIDTH}
      height={ACTIVITY_CANVAS_HEIGHT}
      className="pointer-events-none absolute -start-[9999px] top-0 h-px w-px opacity-0"
      aria-hidden
    />
  );
}
