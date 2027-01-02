import type { ReactNode } from "react";
import { AppShell } from "@/components/app/shell";
import { requirePatient } from "@/lib/account-session";
import { demoEnabled, isDemoPatient } from "@/lib/demo-policy";

export default async function PatientLayout({ children }: { children: ReactNode }) {
  const patient = await requirePatient(true);
  const demo = demoEnabled() && await isDemoPatient(Number(patient.id));
  return <AppShell patientProfile={patient} demo={demo}>{children}</AppShell>;
}
