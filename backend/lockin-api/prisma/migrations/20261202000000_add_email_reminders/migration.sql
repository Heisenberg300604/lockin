-- Email reminders: a per-user master switch with a one-click unsubscribe
-- token, and a per-commitment daily reminder time. Existing commitments start
-- with reminders off (NULL), so nobody gets an email they never asked for;
-- "about to break" nudges still respect the per-user switch.
ALTER TABLE "user_profiles"
  ADD COLUMN "email_reminders" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "unsubscribe_token" UUID NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX "user_profiles_unsubscribe_token_key" ON "user_profiles"("unsubscribe_token");

ALTER TABLE "commitments"
  ADD COLUMN "reminder_time" TEXT,
  ADD COLUMN "last_reminded_on" DATE;
CREATE INDEX "commitments_status_idx" ON "commitments"("status");
