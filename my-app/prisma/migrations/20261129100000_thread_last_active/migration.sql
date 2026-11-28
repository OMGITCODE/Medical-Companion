-- When a conversation was last used, so every device (browser, phone app) opens the latest one.
ALTER TABLE "ChatThread" ADD COLUMN "lastActiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE "ChatThread" SET "lastActiveAt" = "createdAt";
CREATE INDEX "ChatThread_profileId_lastActiveAt_idx" ON "ChatThread"("profileId", "lastActiveAt");
