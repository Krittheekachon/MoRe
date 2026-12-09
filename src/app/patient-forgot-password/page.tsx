import { PatientRecovery } from "@/components/auth/patient-recovery";
export const dynamic = "force-dynamic";
export default function PatientForgotPasswordPage() {
  return <PatientRecovery enabled={process.env.NODE_ENV === "development"} />;
}
