import type { Metadata } from "next";
import { OtherAuth } from "@/components/auth/other-auth";

export const metadata: Metadata = { title: "เข้าสู่ระบบบุคลากร | MoRe" };

export default function DoctorLoginPage() { return <OtherAuth />; }
