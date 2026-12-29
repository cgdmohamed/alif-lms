-- Unique human-readable course slugs for indexable storefront URLs
-- (/individuals/courses/<slug>), plus a history table for old slugs.

ALTER TABLE "Course" ADD COLUMN "slug" VARCHAR(255);

CREATE TABLE "CourseSlug" (
    "slug" VARCHAR(255) NOT NULL,
    "courseId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CourseSlug_pkey" PRIMARY KEY ("slug")
);

CREATE INDEX "CourseSlug_courseId_idx" ON "CourseSlug"("courseId");

ALTER TABLE "CourseSlug" ADD CONSTRAINT "CourseSlug_courseId_fkey"
    FOREIGN KEY ("courseId") REFERENCES "Course"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- Deterministic backfill matching slugifyCourseTitle() in course-slug.ts.
CREATE FUNCTION alif_course_slug(title_text TEXT, course_uuid UUID) RETURNS TEXT AS $$
DECLARE
  base TEXT;
  suffix TEXT := LEFT(REPLACE(course_uuid::TEXT, '-', ''), 8);
  candidate TEXT;
  attempt INT := 2;
BEGIN
  base := LOWER(title_text);
  base := REGEXP_REPLACE(base, '[' || U&'\064B-\065F\0670\0640' || ']', '', 'g');
  base := REGEXP_REPLACE(base, '[' || U&'\0623\0625\0622\0671' || ']', 'ا', 'g');
  base := REGEXP_REPLACE(base, U&'\0649', 'ي', 'g');
  base := REGEXP_REPLACE(base, '[^' || U&'\0621-\064A\066E-\066F\0671-\06D3' || 'a-z0-9]+', '-', 'g');
  base := REGEXP_REPLACE(base, '^-+|-+$', '', 'g');
  base := LEFT(base, 160);
  base := REGEXP_REPLACE(base, '-+$', '', 'g');
  IF base = '' THEN base := 'course'; END IF;

  candidate := base;
  IF EXISTS (SELECT 1 FROM "Course" WHERE "slug" = candidate) THEN
    candidate := base || '-' || suffix;
    WHILE EXISTS (SELECT 1 FROM "Course" WHERE "slug" = candidate) LOOP
      candidate := base || '-' || suffix || '-' || attempt;
      attempt := attempt + 1;
    END LOOP;
  END IF;
  RETURN candidate;
END;
$$ LANGUAGE plpgsql;

UPDATE "Course" SET "slug" = alif_course_slug("title", "id") WHERE "slug" IS NULL;

DROP FUNCTION alif_course_slug(TEXT, UUID);

CREATE UNIQUE INDEX "Course_slug_key" ON "Course"("slug");
