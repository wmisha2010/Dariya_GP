-- Migration: isolate GroupChatterBuffer and GroupMemory by Telegram thread (message_thread_id).
-- Production-safe: adds column with default '' and rebuilds unique index without deleting data.
-- Existing rows receive thread_id = '' (legacy, not mixed into any specific thread).

ALTER TABLE "GroupChatterBuffer" ADD COLUMN "thread_id" TEXT NOT NULL DEFAULT '';
ALTER TABLE "GroupMemory" ADD COLUMN "thread_id" TEXT NOT NULL DEFAULT '';

-- Replace old unique index with thread-aware one.
DROP INDEX IF EXISTS "GroupChatterBuffer_chatId_msgId_key";
CREATE UNIQUE INDEX IF NOT EXISTS "GroupChatterBuffer_chatId_threadId_msgId_key"
  ON "GroupChatterBuffer"("chatId", "thread_id", "msgId")
  WHERE "msgId" IS NOT NULL;

-- Helpful filter index for thread-scoped reads.
CREATE INDEX IF NOT EXISTS "GroupChatterBuffer_chatId_threadId_t_idx"
  ON "GroupChatterBuffer"("chatId", "thread_id", "t");
CREATE INDEX IF NOT EXISTS "GroupMemory_chatId_threadId_id_idx"
  ON "GroupMemory"("chatId", "thread_id", "id");