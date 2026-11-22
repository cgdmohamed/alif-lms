-- Rich text lesson content. Nullable so existing lessons stay untouched.
ALTER TABLE "Lesson" ADD COLUMN "content" TEXT;
