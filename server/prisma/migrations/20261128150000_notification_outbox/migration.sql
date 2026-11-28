-- Transactional outbox for retryable notification work. Notification stays the
-- canonical user inbox; these rows are deleted once the inbox rows exist, so
-- this is a retry queue, not a delivery log.
CREATE TABLE "NotificationOutbox" (
    "id" UUID NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "userIds" JSONB NOT NULL,
    "type" "NotificationType" NOT NULL,
    "category" "NotificationCategory" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "schoolId" UUID,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,

    CONSTRAINT "NotificationOutbox_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "NotificationOutbox_dedupeKey_key" UNIQUE ("dedupeKey")
);

CREATE INDEX "NotificationOutbox_createdAt_idx" ON "NotificationOutbox"("createdAt");

GRANT SELECT, INSERT, UPDATE, DELETE ON "NotificationOutbox" TO alif_app;

-- System-only work queue: caller-scoped school contexts must not see or mutate jobs.
ALTER TABLE "NotificationOutbox" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "NotificationOutbox" FORCE ROW LEVEL SECURITY;
CREATE POLICY notification_outbox_system ON "NotificationOutbox"
  FOR ALL USING (app_is_platform()) WITH CHECK (app_is_platform());
