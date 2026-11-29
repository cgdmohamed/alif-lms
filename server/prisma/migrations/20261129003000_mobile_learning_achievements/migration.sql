BEGIN;

CREATE TABLE "StudentAchievement" (
    "schoolId" UUID NOT NULL REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "studentId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "key" TEXT NOT NULL,
    "earnedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "courseTitle" TEXT,
    CONSTRAINT "StudentAchievement_pkey" PRIMARY KEY ("schoolId", "studentId", "key")
);

-- Backfill only milestones proven by distinct, timestamped completion rows.
SELECT set_config('app.is_platform', 'on', true);
WITH ranked AS (
    SELECT "schoolId", "studentId", "completedAt",
        row_number() OVER (PARTITION BY "schoolId", "studentId" ORDER BY "completedAt", "id") AS ordinal
    FROM "LessonCompletion"
)
INSERT INTO "StudentAchievement" ("schoolId", "studentId", "key", "earnedAt")
SELECT "schoolId", "studentId", CASE ordinal WHEN 1 THEN 'FIRST_LESSON' ELSE 'TEN_LESSONS' END, "completedAt"
FROM ranked WHERE ordinal IN (1, 10);

WITH curriculum AS (
    SELECT m."courseId", COUNT(*) AS total
    FROM "Lesson" l JOIN "Module" m ON m."id" = l."moduleId"
    GROUP BY m."courseId"
)
INSERT INTO "StudentAchievement" ("schoolId", "studentId", "key", "earnedAt", "courseTitle")
SELECT lc."schoolId", lc."studentId", 'COURSE:' || c."id", MAX(lc."completedAt"), c."title"
FROM "LessonCompletion" lc
JOIN "Lesson" l ON l."id" = lc."lessonId"
JOIN "Module" m ON m."id" = l."moduleId" AND m."courseId" = lc."courseId"
JOIN "Course" c ON c."id" = lc."courseId"
JOIN curriculum ON curriculum."courseId" = c."id"
GROUP BY lc."schoolId", lc."studentId", c."id", c."title", curriculum.total
HAVING COUNT(*) = curriculum.total;

ALTER TABLE "StudentAchievement" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StudentAchievement" FORCE ROW LEVEL SECURITY;
CREATE POLICY achievement_read ON "StudentAchievement" FOR SELECT
    USING (app_is_platform() OR ("schoolId" = app_current_school_id() AND (
        "studentId" = app_current_user_id() OR current_setting('app.current_school_role', true) IN ('SCHOOL_ADMIN', 'SCHOOL_TEACHER')
    )));
CREATE POLICY achievement_insert ON "StudentAchievement" FOR INSERT
    WITH CHECK (app_is_platform() OR ("schoolId" = app_current_school_id() AND "studentId" = app_current_user_id()));

COMMIT;
