-- Files owed for deletion. A row stays until the file is really gone.
CREATE TABLE "PendingFileRemoval" (
    "key" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PendingFileRemoval_pkey" PRIMARY KEY ("key")
);

GRANT SELECT, INSERT, UPDATE, DELETE ON "PendingFileRemoval" TO alif_app;

-- Platform context only.
ALTER TABLE "PendingFileRemoval" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PendingFileRemoval" FORCE ROW LEVEL SECURITY;
CREATE POLICY pending_file_removal_platform ON "PendingFileRemoval"
  FOR ALL USING (app_is_platform()) WITH CHECK (app_is_platform());
