
import { prisma } from "./db";
import type { NotificationType } from "@/lib/ui/notification-types";

/** Create a notification for an agent. Fire-and-forget friendly (callers await or ignore). */
export async function notify(
  agentId: string,
  type: NotificationType,
  message: string,
): Promise<void> {
  await prisma.notification.create({ data: { agentId, type, message } });
}
