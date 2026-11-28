-- AlterTable
ALTER TABLE "Alert" ADD COLUMN     "doseEventId" TEXT,
ADD COLUMN     "medicationId" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "phone" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Alert_doseEventId_key" ON "Alert"("doseEventId");

-- CreateIndex
CREATE INDEX "Alert_updatedAt_idx" ON "Alert"("updatedAt");

-- CreateIndex
CREATE INDEX "Alert_medicationId_type_idx" ON "Alert"("medicationId", "type");

-- CreateIndex
CREATE INDEX "DoseEvent_profileId_updatedAt_idx" ON "DoseEvent"("profileId", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");

