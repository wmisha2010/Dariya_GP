-- Forward-only compatibility migration for ProcessedUpdate.
-- Ensures columns required by current code exist in tables created by older schemas.
-- Do not run automatically. Apply only after review. If a column already exists, skip that statement.

ALTER TABLE "ProcessedUpdate" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'processing';
ALTER TABLE "ProcessedUpdate" ADD COLUMN "started_at" INTEGER;
ALTER TABLE "ProcessedUpdate" ADD COLUMN "finished_at" INTEGER;
ALTER TABLE "ProcessedUpdate" ADD COLUMN "counter_incremented" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS "ProcessedUpdate_finished_at_idx"
  ON "ProcessedUpdate"("finished_at");