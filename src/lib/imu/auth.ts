import "server-only";

import { accountSession, currentAccount } from "@/lib/account-session";
import { AccountError } from "@/lib/account-validation";
import { developerEnabled } from "@/lib/developer-policy";

export type ImuOperator = {
  userId: number | null;
  role: "doctor" | "therapist" | "admin" | "developer";
};

const STAFF_ROLES = new Set(["doctor", "therapist", "admin"]);

export async function currentImuOperator(): Promise<ImuOperator | null> {
  const account = await currentAccount();
  if (account && STAFF_ROLES.has(account.role)) {
    return {
      userId: account.id,
      role: account.role as "doctor" | "therapist" | "admin",
    };
  }
  if (developerEnabled()) {
    const session = await accountSession();
    if (session.developer) {
      return { userId: null, role: "developer" };
    }
  }
  return null;
}

export async function requireImuOperator(): Promise<ImuOperator> {
  const operator = await currentImuOperator();
  if (!operator) {
    throw new AccountError("กรุณาเข้าสู่ระบบบุคลากรทางการแพทย์หรือบัญชีผู้พัฒนาเพื่อใช้งาน IMU", 401);
  }
  return operator;
}
