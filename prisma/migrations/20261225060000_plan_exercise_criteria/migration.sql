-- Per-patient angle criteria versioned with each immutable plan_exercises row.
CREATE TABLE "plan_exercise_criteria" (
    "id" SERIAL NOT NULL,
    "plan_exercise_id" INTEGER NOT NULL,
    "exercise_id" INTEGER NOT NULL,
    "base_definition_version" SMALLINT NOT NULL,
    "base_criteria_version" SMALLINT NOT NULL,
    "created_by" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL,
    "note" TEXT,
    CONSTRAINT "plan_exercise_criteria_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "plan_exercise_criteria_plan_exercise_id_key" ON "plan_exercise_criteria"("plan_exercise_id");

ALTER TABLE "plan_exercise_criteria" ADD CONSTRAINT "plan_exercise_criteria_plan_exercise_id_fkey" FOREIGN KEY ("plan_exercise_id") REFERENCES "plan_exercises"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "plan_exercise_criteria" ADD CONSTRAINT "plan_exercise_criteria_exercise_id_fkey" FOREIGN KEY ("exercise_id") REFERENCES "exercises"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "plan_exercise_criteria" ADD CONSTRAINT "plan_exercise_criteria_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE TABLE "plan_exercise_criteria_ranges" (
    "plan_criteria_id" INTEGER NOT NULL,
    "source" VARCHAR(20) NOT NULL DEFAULT 'image-2d',
    "side" VARCHAR(20) NOT NULL,
    "phase" VARCHAR(30) NOT NULL,
    "min_value" DECIMAL(8,3),
    "max_value" DECIMAL(8,3),
    CONSTRAINT "plan_exercise_criteria_ranges_pkey" PRIMARY KEY ("plan_criteria_id","source","side","phase")
);

ALTER TABLE "plan_exercise_criteria_ranges" ADD CONSTRAINT "plan_exercise_criteria_ranges_plan_criteria_id_fkey" FOREIGN KEY ("plan_criteria_id") REFERENCES "plan_exercise_criteria"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "repetitions" ADD COLUMN "plan_criteria_id" INTEGER;
ALTER TABLE "repetitions" ADD CONSTRAINT "repetitions_plan_criteria_id_fkey" FOREIGN KEY ("plan_criteria_id") REFERENCES "plan_exercise_criteria"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
