import { mutation } from "@/lib/account-http";
import { deleteTemplate, staffIdentity, writeTemplate } from "@/lib/doctor-service";
export async function POST(request: Request) { return mutation(request, async input => writeTemplate(await staffIdentity(), input)); }
export async function DELETE(request: Request) { return mutation(request, async input => deleteTemplate(await staffIdentity(), input)); }
