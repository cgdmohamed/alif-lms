-- Unified platform PR-1: B2C identity primitives — buyer accounts, learner
-- profiles, customer sessions, one-time email tokens, customer-actor audit,
-- and the direct-tenant school flag. All changes are additive; existing rows
-- and policies are untouched.

CREATE TABLE "DirectCustomer" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "phone" TEXT,
    "emailVerifiedAt" TIMESTAMP(3),
    "policyVersion" TEXT,
    "policyAcceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DirectCustomer_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DirectCustomer_email_key" ON "DirectCustomer"("email");

CREATE TABLE "CustomerRefreshToken" (
    "id" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerRefreshToken_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CustomerRefreshToken_tokenHash_key" ON "CustomerRefreshToken"("tokenHash");
CREATE INDEX "CustomerRefreshToken_customerId_idx" ON "CustomerRefreshToken"("customerId");

CREATE TABLE "CustomerEmailToken" (
    "id" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "purpose" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerEmailToken_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CustomerEmailToken_tokenHash_key" ON "CustomerEmailToken"("tokenHash");
CREATE INDEX "CustomerEmailToken_customerId_purpose_idx" ON "CustomerEmailToken"("customerId", "purpose");

CREATE TABLE "LearnerProfile" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "userId" UUID,
    "grade" VARCHAR(50),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LearnerProfile_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LearnerProfile_ownerId_idx" ON "LearnerProfile"("ownerId");
CREATE UNIQUE INDEX "LearnerProfile_userId_key" ON "LearnerProfile"("userId");

-- Individual learner sessions keep their profile linkage on the shared
-- RefreshToken table so refresh re-issues the context and profile deletion
-- cascades sessions away.
ALTER TABLE "RefreshToken" ADD COLUMN "learnerProfileId" UUID;
CREATE INDEX "RefreshToken_learnerProfileId_idx" ON "RefreshToken"("learnerProfileId");

-- Commerce/identity events may be performed by a DirectCustomer; the only
-- existing-column change in this migration is making the staff actor nullable.
ALTER TABLE "AuditLog" ALTER COLUMN "actorId" DROP NOT NULL;
ALTER TABLE "AuditLog" ADD COLUMN "actorCustomerId" UUID;

-- The compatibility tenant stays a plain School row; the flag marks it so
-- school-facing surfaces can exclude or label it.
ALTER TABLE "School" ADD COLUMN "isDirectTenant" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "CustomerRefreshToken" ADD CONSTRAINT "CustomerRefreshToken_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "DirectCustomer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CustomerEmailToken" ADD CONSTRAINT "CustomerEmailToken_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "DirectCustomer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LearnerProfile" ADD CONSTRAINT "LearnerProfile_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "DirectCustomer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LearnerProfile" ADD CONSTRAINT "LearnerProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "RefreshToken" ADD CONSTRAINT "RefreshToken_learnerProfileId_fkey" FOREIGN KEY ("learnerProfileId") REFERENCES "LearnerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorCustomerId_fkey" FOREIGN KEY ("actorCustomerId") REFERENCES "DirectCustomer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Identity tables are platform-context only (services run withSystem); FORCE
-- RLS keeps any future school-scoped session from reading buyer data.
GRANT SELECT, INSERT, UPDATE, DELETE ON "DirectCustomer" TO alif_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "CustomerRefreshToken" TO alif_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "CustomerEmailToken" TO alif_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "LearnerProfile" TO alif_app;

ALTER TABLE "DirectCustomer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DirectCustomer" FORCE ROW LEVEL SECURITY;
CREATE POLICY direct_customer_platform ON "DirectCustomer"
  FOR ALL USING (app_is_platform()) WITH CHECK (app_is_platform());

ALTER TABLE "CustomerRefreshToken" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CustomerRefreshToken" FORCE ROW LEVEL SECURITY;
CREATE POLICY customer_refresh_platform ON "CustomerRefreshToken"
  FOR ALL USING (app_is_platform()) WITH CHECK (app_is_platform());

ALTER TABLE "CustomerEmailToken" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CustomerEmailToken" FORCE ROW LEVEL SECURITY;
CREATE POLICY customer_email_platform ON "CustomerEmailToken"
  FOR ALL USING (app_is_platform()) WITH CHECK (app_is_platform());

ALTER TABLE "LearnerProfile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LearnerProfile" FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_profile_platform ON "LearnerProfile"
  FOR ALL USING (app_is_platform()) WITH CHECK (app_is_platform());
