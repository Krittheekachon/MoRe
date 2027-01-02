import { CircularLoader } from "@/components/ui/circular-loader";

export default function DoctorLoading() {
  return (
    <main className="system-app">
      <CircularLoader label="กำลังโหลดข้อมูลบุคลากร…" />
    </main>
  );
}
