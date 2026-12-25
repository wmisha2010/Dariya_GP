-- Migration for durable webhook update deduplication.
-- Run only after explicit approval. Do not run in Production without approval.
CREATE TABLE IF NOT EXISTS "ProcessedUpdate" (
  "update_id" INTEGER PRIMARY KEY,
  "processed_at" INTEGER NOT NULL
);
