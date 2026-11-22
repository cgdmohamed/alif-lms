-- Assignment hardening: optional user references, target shape, deduplication
-- and same-school integrity. Every statement below is safe to re-run.

-- 1. Foreign keys for the optional user references. These back the Prisma
--    relations named "AssignmentStudent" and "AssignmentCreator".
--    ON UPDATE CASCADE matches every other FK in this schema and Prisma's
--    default referential action for updates.
DO $assignment_hardening$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'Assignment_studentId_fkey'
      AND conrelid = 'public."Assignment"'::regclass
  ) THEN
    ALTER TABLE "Assignment"
      ADD CONSTRAINT "Assignment_studentId_fkey"
      FOREIGN KEY ("studentId") REFERENCES "User"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'Assignment_createdById_fkey'
      AND conrelid = 'public."Assignment"'::regclass
  ) THEN
    ALTER TABLE "Assignment"
      ADD CONSTRAINT "Assignment_createdById_fkey"
      FOREIGN KEY ("createdById") REFERENCES "User"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END
$assignment_hardening$;

-- 2. Exactly one target must be populated, and it must agree with "target".
DO $assignment_hardening$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'Assignment_target_shape_check'
      AND conrelid = 'public."Assignment"'::regclass
  ) THEN
    ALTER TABLE "Assignment"
      ADD CONSTRAINT "Assignment_target_shape_check"
      CHECK (
        ("target" = 'CLASS' AND "classGroupId" IS NOT NULL AND "studentId" IS NULL)
        OR
        ("target" = 'STUDENT' AND "studentId" IS NOT NULL AND "classGroupId" IS NULL)
      );
  END IF;
END
$assignment_hardening$;

-- 3. One assignment per class/course/school and per student/course/school.
--    Partial indexes leave the unused target column out of the key.
CREATE UNIQUE INDEX IF NOT EXISTS "Assignment_schoolId_courseId_classGroupId_key"
  ON "Assignment" ("schoolId", "courseId", "classGroupId")
  WHERE "classGroupId" IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "Assignment_schoolId_courseId_studentId_key"
  ON "Assignment" ("schoolId", "courseId", "studentId")
  WHERE "studentId" IS NOT NULL;

-- 4. Same-school integrity for both target references.
--    A composite FK on (schoolId, classGroupId) -> (schoolId, id) with
--    ON DELETE SET NULL would also try to null the NOT NULL "schoolId" column
--    when the parent row is deleted, so use BEFORE INSERT/UPDATE triggers.
--    The student lookup is restricted to the assignment's school so that a
--    membership in a *different* school is reported as a mismatch (a student
--    may legitimately belong to several schools).
CREATE OR REPLACE FUNCTION enforce_assignment_same_school()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $assignment_hardening$
DECLARE
  v_class_school   uuid;
  v_student_school uuid;
BEGIN
  IF NEW."classGroupId" IS NOT NULL THEN
    SELECT "schoolId" INTO v_class_school
      FROM "ClassGroup"
     WHERE "id" = NEW."classGroupId";

    IF v_class_school IS DISTINCT FROM NEW."schoolId" THEN
      RAISE EXCEPTION
        'Assignment class % belongs to school %, not school %',
        NEW."classGroupId", v_class_school, NEW."schoolId"
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF NEW."studentId" IS NOT NULL THEN
    SELECT "schoolId" INTO v_student_school
      FROM "SchoolMembership"
     WHERE "userId" = NEW."studentId"
       AND "schoolId" = NEW."schoolId"
     LIMIT 1;

    IF v_student_school IS DISTINCT FROM NEW."schoolId" THEN
      RAISE EXCEPTION
        'Assignment student % has no SchoolMembership in school %',
        NEW."studentId", NEW."schoolId"
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END
$assignment_hardening$;

DROP TRIGGER IF EXISTS "Assignment_same_school_trg" ON "Assignment";
CREATE TRIGGER "Assignment_same_school_trg"
  BEFORE INSERT OR UPDATE ON "Assignment"
  FOR EACH ROW
  EXECUTE FUNCTION enforce_assignment_same_school();
