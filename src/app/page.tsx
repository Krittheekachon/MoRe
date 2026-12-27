import type { Metadata } from "next";
import { RoleChooser } from "@/components/auth/role-chooser";
import "./role-choice.css";

export const metadata: Metadata = {
  title: "เลือกประเภทผู้ใช้งาน | MoRe",
  description: "เลือกเข้าสู่ระบบในฐานะผู้ป่วย หรือบุคลากรทางการแพทย์",
};

export default function Home() {
  return <RoleChooser />;
}
