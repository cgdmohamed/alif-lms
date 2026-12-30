-- Single-use password reset links for school staff. Only the token hash is stored.
CREATE TABLE "StaffPasswordReset" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "credential" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffPasswordReset_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StaffPasswordReset_tokenHash_key" ON "StaffPasswordReset"("tokenHash");
CREATE INDEX "StaffPasswordReset_userId_idx" ON "StaffPasswordReset"("userId");

ALTER TABLE "StaffPasswordReset" ADD CONSTRAINT "StaffPasswordReset_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE, DELETE ON "StaffPasswordReset" TO alif_app;

-- Platform context only: no school session may read reset tokens.
ALTER TABLE "StaffPasswordReset" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StaffPasswordReset" FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_password_reset_platform ON "StaffPasswordReset"
  FOR ALL USING (app_is_platform()) WITH CHECK (app_is_platform());
