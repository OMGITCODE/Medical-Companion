-- CreateEnum
CREATE TYPE "ReadingKind" AS ENUM ('BLOOD_SUGAR', 'BLOOD_PRESSURE', 'PULSE', 'SPO2', 'WEIGHT', 'TEMPERATURE');

-- CreateEnum
CREATE TYPE "ReadingContext" AS ENUM ('FASTING', 'AFTER_MEAL', 'BEDTIME', 'RANDOM');

-- CreateEnum
CREATE TYPE "MemorySource" AS ENUM ('CHAT', 'MANUAL', 'DEVICE');

-- CreateEnum
CREATE TYPE "MemoryCategory" AS ENUM ('CONDITION', 'EVENT', 'DOCTOR_INSTRUCTION', 'ALLERGY', 'PREFERENCE', 'OTHER');

-- CreateTable
CREATE TABLE "HealthReading" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "kind" "ReadingKind" NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "value2" DOUBLE PRECISION,
    "unit" TEXT NOT NULL,
    "context" "ReadingContext",
    "measuredAt" TIMESTAMP(3) NOT NULL,
    "source" "MemorySource" NOT NULL DEFAULT 'CHAT',
    "note" TEXT,
    "threadId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HealthReading_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemoryNote" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "category" "MemoryCategory" NOT NULL DEFAULT 'OTHER',
    "source" "MemorySource" NOT NULL DEFAULT 'CHAT',
    "threadId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MemoryNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "HealthReading_profileId_kind_measuredAt_idx" ON "HealthReading"("profileId", "kind", "measuredAt");

-- CreateIndex
CREATE INDEX "HealthReading_profileId_updatedAt_idx" ON "HealthReading"("profileId", "updatedAt");

-- CreateIndex
CREATE INDEX "MemoryNote_profileId_createdAt_idx" ON "MemoryNote"("profileId", "createdAt");

-- CreateIndex
CREATE INDEX "MemoryNote_profileId_updatedAt_idx" ON "MemoryNote"("profileId", "updatedAt");

-- AddForeignKey
ALTER TABLE "HealthReading" ADD CONSTRAINT "HealthReading_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemoryNote" ADD CONSTRAINT "MemoryNote_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

