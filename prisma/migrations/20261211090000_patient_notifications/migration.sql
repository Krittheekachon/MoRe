CREATE TABLE "notifications" (
  "id" SERIAL PRIMARY KEY,
  "patient_id" INTEGER NOT NULL REFERENCES "patient_profiles"("patient_id") ON DELETE NO ACTION ON UPDATE NO ACTION,
  "event_type" VARCHAR(40) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "notifications_patient_id_event_type_key" ON "notifications"("patient_id", "event_type");
CREATE INDEX "notifications_created_at_id_idx" ON "notifications"("created_at", "id");
CREATE TABLE "notification_reads" (
  "notification_id" INTEGER NOT NULL REFERENCES "notifications"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
  "user_id" INTEGER NOT NULL REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
  "read_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("notification_id", "user_id")
);
CREATE INDEX "notification_reads_user_id_idx" ON "notification_reads"("user_id");
