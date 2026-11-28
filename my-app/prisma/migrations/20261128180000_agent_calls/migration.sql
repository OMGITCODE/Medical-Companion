CREATE TABLE "AgentCall" (
  "conversationId" TEXT PRIMARY KEY,
  "phone" TEXT NOT NULL,
  "direction" TEXT NOT NULL,
  "profileId" TEXT,
  "version" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "AgentCall_expiresAt_idx" ON "AgentCall"("expiresAt");
