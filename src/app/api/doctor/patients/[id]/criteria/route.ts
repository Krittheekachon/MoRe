import { mutation } from "@/lib/account-http";
import { trainingId } from "@/lib/training-api";
import { integrationDoctor } from "@/lib/patient-doctor-integration";
import { savePatientPlanCriteria } from "@/lib/plan-criteria-service";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
  return mutation(request, async input => savePatientPlanCriteria(await integrationDoctor(), trainingId((await context.params).id), input));
}
