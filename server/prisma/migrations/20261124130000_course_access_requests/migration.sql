-- Persisted license/access requests from schools, reviewed by the platform owner.
CREATE TYPE "CourseAccessRequestStatus" AS ENUM ('PENDING', 'FULFILLED', 'DISMISSED');

CREATE TABLE "CourseAccessRequest" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "requestedById" UUID NOT NULL,
    "requestedSeats" INTEGER NOT NULL DEFAULT 5,
    "note" VARCHAR(500),
    "status" "CourseAccessRequestStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "resolvedById" UUID,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "CourseAccessRequest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CourseAccessRequest_schoolId_courseId_key" ON "CourseAccessRequest"("schoolId", "courseId");
CREATE INDEX "CourseAccessRequest_status_createdAt_idx" ON "CourseAccessRequest"("status", "createdAt");
CREATE INDEX "CourseAccessRequest_courseId_idx" ON "CourseAccessRequest"("courseId");

ALTER TABLE "CourseAccessRequest" ADD CONSTRAINT "CourseAccessRequest_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseAccessRequest" ADD CONSTRAINT "CourseAccessRequest_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseAccessRequest" ADD CONSTRAINT "CourseAccessRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseAccessRequest" ADD CONSTRAINT "CourseAccessRequest_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- School-owned rows stay visible only to that school and to platform actors.
ALTER TABLE "CourseAccessRequest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CourseAccessRequest" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "CourseAccessRequest"
  USING (app_is_platform() OR "schoolId" = app_current_school_id())
  WITH CHECK (app_is_platform() OR "schoolId" = app_current_school_id());
