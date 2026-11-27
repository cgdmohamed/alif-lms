import type { ActivityConfig } from '@alif/activities';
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

/**
 * Static, answer-free projection of a launched activity. It is drawn into the
 * same fixed 1080p canvas contract as the whiteboard so the existing ScreenShare
 * slot (and therefore the recording) shows it automatically.
 */
export function ActivityBroadcaster({
  canvasRef,
  config,
  title,
}: {
  canvasRef: MutableRefObject<HTMLCanvasElement | null>;
  config: ActivityConfig;
  title: string;
}) {
  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const width = canvas.width;
    const height = canvas.height;
    context.direction = 'rtl';
    context.textAlign = 'right';
    context.textBaseline = 'top';
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.fillStyle = '#0f5132';
    context.fillRect(0, 0, 18, height);
    context.fillStyle = '#1f2937';
    context.font = 'bold 64px sans-serif';
    context.fillText(title, width - 100, 80, width - 200);
    context.fillStyle = '#1f7a53';
    context.font = '48px sans-serif';
    context.fillText(KIND_TITLES[config.kind], width - 100, 180, width - 200);
    context.fillStyle = '#1f2937';
    context.font = '40px sans-serif';
    linesOf(config).forEach((line, index) => {
      const y = 290 + index * 82;
      if (y > height - 100) return;
      context.fillText(line, width - 120, y, width - 240);
    });
  }, [canvasRef, config, title]);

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
