-- In-app notifications, push subscriptions and the shared realtime event types.
CREATE TYPE "NotificationType" AS ENUM (
  'LIVE_SCHEDULED', 'LIVE_UPDATED', 'LIVE_CANCELLED', 'LIVE_STARTING',
  'RECORDING_READY', 'ASSIGNMENT_CREATED', 'ASSIGNMENT_DUE_SOON',
  'ASSIGNMENT_OVERDUE', 'SUBMISSION_SUBMITTED', 'SUBMISSION_GRADED',
  'ACCESS_REQUEST_SUBMITTED', 'ACCESS_REQUEST_RESOLVED', 'INVOICE_ISSUED',
  'PAYMENT_RECORDED', 'INSTALLMENT_DUE', 'LICENSE_STATUS_CHANGED',
  'MEMBER_CREATED', 'MEMBER_UPDATED', 'STUDENT_CODE_REGENERATED',
  'SECURITY_CHANGED', 'SCHOOL_UPDATED', 'MESSAGE_NEW'
);

CREATE TYPE "NotificationCategory" AS ENUM (
  'LIVE', 'LEARNING', 'BILLING', 'ACCESS', 'ACCOUNT', 'SCHOOL', 'MESSAGE'
);

CREATE TYPE "PushPlatform" AS ENUM ('WEB', 'EXPO', 'IOS', 'ANDROID');

CREATE TABLE "Notification" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "schoolId" UUID,
    "type" "NotificationType" NOT NULL,
    "category" "NotificationCategory" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "payload" JSONB,
    "readAt" TIMESTAMP(3),
    "dedupeKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PushSubscription" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "platform" "PushPlatform" NOT NULL,
    "token" TEXT NOT NULL,
    "endpoint" TEXT,
    "keys" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Notification_userId_dedupeKey_key" ON "Notification"("userId", "dedupeKey");
CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt");
CREATE INDEX "Notification_userId_readAt_createdAt_idx" ON "Notification"("userId", "readAt", "createdAt");
CREATE INDEX "Notification_userId_category_createdAt_idx" ON "Notification"("userId", "category", "createdAt");
CREATE INDEX "Notification_unread_idx" ON "Notification"("userId", "createdAt") WHERE "readAt" IS NULL;
CREATE UNIQUE INDEX "PushSubscription_token_key" ON "PushSubscription"("token");
CREATE INDEX "PushSubscription_userId_platform_idx" ON "PushSubscription"("userId", "platform");

ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_schoolId_fkey"
  FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Notifications and push tokens are private to their owner; trusted system jobs
-- use withSystem() to create rows for other users.
ALTER TABLE "Notification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Notification" FORCE ROW LEVEL SECURITY;
CREATE POLICY notification_access ON "Notification"
  FOR ALL USING (app_is_platform() OR "userId" = app_current_user_id())
  WITH CHECK (app_is_platform() OR "userId" = app_current_user_id());

ALTER TABLE "PushSubscription" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PushSubscription" FORCE ROW LEVEL SECURITY;
CREATE POLICY push_subscription_access ON "PushSubscription"
  FOR ALL USING (app_is_platform() OR "userId" = app_current_user_id())
  WITH CHECK (app_is_platform() OR "userId" = app_current_user_id());
