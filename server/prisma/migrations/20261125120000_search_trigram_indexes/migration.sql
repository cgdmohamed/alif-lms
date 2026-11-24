-- Global search uses case-insensitive contains (ILIKE '%q%') across these
-- columns. Plain B-tree indexes cannot serve a leading wildcard, so trigram
-- GIN indexes keep short search queries from scanning every row.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS "Course_title_trgm_idx" ON "Course" USING gin ("title" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Course_targetAudience_trgm_idx" ON "Course" USING gin ("targetAudience" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Course_description_trgm_idx" ON "Course" USING gin ("description" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "User_name_trgm_idx" ON "User" USING gin ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "User_email_trgm_idx" ON "User" USING gin ("email" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "SchoolMembership_studentCode_trgm_idx" ON "SchoolMembership" USING gin ("studentCode" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "School_name_trgm_idx" ON "School" USING gin ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "School_code_trgm_idx" ON "School" USING gin ("code" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "Invoice_number_trgm_idx" ON "Invoice" USING gin ("number" gin_trgm_ops);
