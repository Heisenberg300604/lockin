-- Restarting a broken commitment creates a new attempt linked to the broken
-- one, which stays in history untouched. Each attempt can be restarted once.
ALTER TABLE "commitments"
  ADD COLUMN "attempt" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "restarted_from_id" UUID;
CREATE UNIQUE INDEX "commitments_restarted_from_id_key" ON "commitments"("restarted_from_id");
ALTER TABLE "commitments"
  ADD CONSTRAINT "commitments_restarted_from_id_fkey" FOREIGN KEY ("restarted_from_id")
  REFERENCES "commitments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
