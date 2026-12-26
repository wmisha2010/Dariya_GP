-- Migration for durable webhook update deduplication and idempotency.
-- Production-safe: creates missing table and indexes without deleting data.
CREATE TABLE IF NOT EXISTS "ProcessedUpdate" (
  "update_id" INTEGER PRIMARY KEY,
  "status" TEXT NOT NULL DEFAULT 'processing',
  "started_at" INTEGER NOT NULL,
  "finished_at" INTEGER,
  "counter_incremented" INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS "ProcessedUpdate_finished_at_idx"
  ON "ProcessedUpdate"("finished_at");
CREATE UNIQUE INDEX IF NOT EXISTS "GroupChatterBuffer_chatId_msgId_key"
  ON "GroupChatterBuffer"("chatId", "msgId")
  WHERE "msgId" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "GroupCorrection_chatId_sourceMessageId_key"
  ON "GroupCorrection"("chatId", "sourceMessageId")
  WHERE "sourceMessageId" IS NOT NULL;
