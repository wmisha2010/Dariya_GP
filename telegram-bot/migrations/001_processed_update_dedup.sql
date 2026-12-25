-- Migration for durable webhook update deduplication and idempotency.
-- Run only after explicit approval. Do not run in Production without approval.
ALTER TABLE ProcessedUpdate ADD COLUMN counter_incremented INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ProcessedUpdate ADD COLUMN status TEXT NOT NULL DEFAULT 'processing';
ALTER TABLE ProcessedUpdate ADD COLUMN started_at INTEGER;
ALTER TABLE ProcessedUpdate ADD COLUMN finished_at INTEGER;
UPDATE ProcessedUpdate
SET status = 'done',
    started_at = COALESCE(started_at, processed_at),
    finished_at = COALESCE(finished_at, processed_at)
WHERE processed_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS ProcessedUpdate_finished_at_idx ON ProcessedUpdate(finished_at);
CREATE UNIQUE INDEX IF NOT EXISTS GroupChatterBuffer_chatId_msgId_key ON GroupChatterBuffer(chatId, msgId) WHERE msgId IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS GroupCorrection_chatId_sourceMessageId_key ON GroupCorrection(chatId, sourceMessageId) WHERE sourceMessageId IS NOT NULL;
