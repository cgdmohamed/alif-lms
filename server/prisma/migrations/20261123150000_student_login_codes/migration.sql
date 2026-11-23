-- Code-only student login. Codes are unique per student membership and
-- remain nullable because staff memberships do not use them.
ALTER TABLE "SchoolMembership"
  ADD COLUMN "studentCode" VARCHAR(16);

CREATE UNIQUE INDEX "SchoolMembership_studentCode_key"
  ON "SchoolMembership"("studentCode");
