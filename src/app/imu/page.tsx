import { redirect } from "next/navigation";
import { currentImuOperator } from "@/lib/imu/auth";
import { ImuConsole } from "@/components/app/imu-console";

export const dynamic = "force-dynamic";

export default async function ImuPage() {
  const operator = await currentImuOperator();
  if (!operator) {
    redirect("/doctor/login");
  }
  return <ImuConsole operatorRole={operator.role} />;
}
