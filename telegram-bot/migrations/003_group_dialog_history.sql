-- Изоляция общей истории группового диалога от GroupChatter.
-- Таблица GroupDialogHistory хранит все реплики участников и ответы Дарии
-- во всех группах и Telegram-темах, независимо от GroupChatter.

CREATE TABLE IF NOT EXISTS "GroupDialogHistory" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "chatId" TEXT NOT NULL,
  "thread_id" TEXT NOT NULL DEFAULT '',
  "msgId" INTEGER,
  "who" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "t" INTEGER NOT NULL,
  "replyToMsgId" INTEGER,
  "createdAt" TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Уникальный индекс: повторная обработка webhook не создаёт дубль (по Telegram msgId).
CREATE UNIQUE INDEX IF NOT EXISTS "GroupDialogHistory_chatId_threadId_msgId_key"
  ON "GroupDialogHistory"("chatId","thread_id","msgId") WHERE "msgId" IS NOT NULL;

-- Индекс для хронологического чтения.
CREATE INDEX IF NOT EXISTS "GroupDialogHistory_chatId_threadId_t_idx"
  ON "GroupDialogHistory"("chatId","thread_id","t");

-- Индекс для очистки по чату.
CREATE INDEX IF NOT EXISTS "GroupDialogHistory_chatId_idx"
  ON "GroupDialogHistory"("chatId");
