import type { CourseDetail } from '../../api/types';
import type { IconName } from '../icons';

export type CourseLesson = CourseDetail['modules'][number]['lessons'][number];

/** Icon and short Arabic label shared by the course and lesson screens. */
export function lessonIcon(lesson: CourseLesson): IconName {
  if (lesson.kind === 'QUIZ') return 'quiz';
  if (lesson.kind === 'ASSIGNMENT') return 'assignment';
  if (lesson.kind === 'ACTIVITY') return 'list';
  if (lesson.type === 'TEXT') return 'document';
  if (lesson.type === 'LIVE_RECORDING') return 'video';
  if (lesson.type === 'LIVE') return 'live';
  return 'play';
}

export function lessonKindLabel(lesson: CourseLesson): string {
  if (lesson.kind === 'ACTIVITY') return 'نشاط تفاعلي';
  if (lesson.kind === 'QUIZ') return `اختبار · ${lesson.questions.length} سؤال`;
  if (lesson.kind === 'ASSIGNMENT') return `تكليف${lesson.maxPoints ? ` · ${lesson.maxPoints} نقطة` : ''}`;
  if (lesson.type === 'TEXT') return 'درس نصي';
  if (lesson.type === 'LIVE_RECORDING') return 'تسجيل لقاء';
  if (lesson.type === 'LIVE') return 'لقاء مباشر';
  return 'درس';
}

/** Recordings carry a raw UTC timestamp in their title; show a calm label. */
export function lessonTitle(lesson: CourseLesson): string {
  if (lesson.type !== 'LIVE_RECORDING') return lesson.title;
  return lesson.title.replace(/\s+\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/, '') || 'تسجيل لقاء';
}
