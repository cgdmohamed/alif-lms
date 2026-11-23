-- Indexes supporting the paginated admin list queries (filter + ORDER BY + skip/take).
CREATE INDEX IF NOT EXISTS "User_globalRole_name_idx" ON "User"("globalRole", "name");
CREATE INDEX IF NOT EXISTS "School_createdAt_idx" ON "School"("createdAt");
CREATE INDEX IF NOT EXISTS "SchoolMembership_schoolId_createdAt_idx" ON "SchoolMembership"("schoolId", "createdAt");
CREATE INDEX IF NOT EXISTS "Course_status_createdAt_idx" ON "Course"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "Submission_lessonId_submittedAt_idx" ON "Submission"("lessonId", "submittedAt");
CREATE INDEX IF NOT EXISTS "Invoice_schoolId_createdAt_idx" ON "Invoice"("schoolId", "createdAt");
CREATE INDEX IF NOT EXISTS "Assignment_schoolId_createdAt_idx" ON "Assignment"("schoolId", "createdAt");
