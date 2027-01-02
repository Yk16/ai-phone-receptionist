ALTER TABLE "CallSession"
  ADD COLUMN "voiceHeartbeatAt" TIMESTAMPTZ(3),
  ADD COLUMN "endRequestedAt" TIMESTAMPTZ(3),
  ADD COLUMN "endRequestedBy" TEXT,
  ADD COLUMN "endReason" TEXT;

CREATE INDEX "CallSession_status_voiceHeartbeatAt_idx"
  ON "CallSession" ("status", "voiceHeartbeatAt");
