CREATE TABLE "imu_devices" (
  "id" SERIAL PRIMARY KEY,
  "device_code" VARCHAR(60) NOT NULL,
  "label" VARCHAR(120) NOT NULL,
  "token_hash" VARCHAR(64) NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "last_seen_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "imu_devices_device_code_key" ON "imu_devices"("device_code");
CREATE UNIQUE INDEX "imu_devices_token_hash_key" ON "imu_devices"("token_hash");

CREATE TABLE "imu_recordings" (
  "id" SERIAL PRIMARY KEY,
  "device_id" INTEGER NOT NULL REFERENCES "imu_devices"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
  "started_by_user_id" INTEGER REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
  "exercise_session_id" INTEGER REFERENCES "exercise_sessions"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
  "status" VARCHAR(20) NOT NULL DEFAULT 'recording',
  "sample_rate_hz" SMALLINT,
  "sensor_map_json" JSONB NOT NULL,
  "notes" TEXT,
  "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ended_at" TIMESTAMPTZ(6),
  "frame_count" INTEGER NOT NULL DEFAULT 0,
  "dropped_frames" INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX "imu_recordings_device_id_started_at_idx" ON "imu_recordings"("device_id", "started_at");
CREATE INDEX "imu_recordings_exercise_session_id_idx" ON "imu_recordings"("exercise_session_id");

CREATE TABLE "imu_raw_chunks" (
  "id" SERIAL PRIMARY KEY,
  "recording_id" INTEGER NOT NULL REFERENCES "imu_recordings"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
  "chunk_index" INTEGER NOT NULL,
  "started_ts_ms" BIGINT NOT NULL,
  "ended_ts_ms" BIGINT NOT NULL,
  "frame_count" SMALLINT NOT NULL,
  "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "frames_json" JSONB NOT NULL
);
CREATE UNIQUE INDEX "imu_raw_chunks_recording_id_chunk_index_key" ON "imu_raw_chunks"("recording_id", "chunk_index");
