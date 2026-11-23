-- Lessons can be scheduled live sessions, not just videos/text/recordings.
ALTER TYPE "LessonType" ADD VALUE IF NOT EXISTS 'LIVE';
