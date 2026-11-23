-- CreateEnum
CREATE TYPE "CourseCoverType" AS ENUM ('IMAGE', 'VIDEO');

-- CreateTable
CREATE TABLE "CourseCategory" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourseCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CourseCategoryLink" (
    "courseId" UUID NOT NULL,
    "categoryId" UUID NOT NULL,

    CONSTRAINT "CourseCategoryLink_pkey" PRIMARY KEY ("courseId","categoryId")
);

-- AlterTable
ALTER TABLE "Course" ADD COLUMN     "coverKey" VARCHAR(255),
ADD COLUMN     "coverType" "CourseCoverType" NOT NULL DEFAULT 'IMAGE',
ADD COLUMN     "lengthLabel" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "targetAudience" TEXT NOT NULL DEFAULT '';

-- CreateIndex
CREATE UNIQUE INDEX "CourseCategory_name_key" ON "CourseCategory"("name");

-- CreateIndex
CREATE INDEX "CourseCategory_name_idx" ON "CourseCategory"("name");

-- CreateIndex
CREATE INDEX "CourseCategoryLink_categoryId_idx" ON "CourseCategoryLink"("categoryId");

-- CreateIndex
CREATE INDEX "License_courseId_status_idx" ON "License"("courseId", "status");

-- AddForeignKey
ALTER TABLE "CourseCategoryLink" ADD CONSTRAINT "CourseCategoryLink_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseCategoryLink" ADD CONSTRAINT "CourseCategoryLink_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "CourseCategory"("id") ON DELETE CASCADE ON UPDATE CASCADE;
