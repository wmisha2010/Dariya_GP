-- Forward-only migration for GroupDialogHistory read performance.
-- Supports ORDER BY t, msgId IS NULL, msgId, id in buildOwnerGroupHistoryContext.
-- Do not run automatically. Apply only after review.

CREATE INDEX IF NOT EXISTS "GroupDialogHistory_chatId_t_msgIdNull_msgId_idx"
  ON "GroupDialogHistory"("chatId", "t", (msgId IS NULL), "msgId");