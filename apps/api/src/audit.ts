import type { Prisma } from "@vigiasite/core";
import type { SessionUser } from "./contracts";

type AuditEntry = {
  action: string;
  entity: "site" | "client" | "user" | "ticket";
  entityId: number;
  details?: Prisma.InputJsonObject;
};

/** Registra quem fez o quê. Use dentro da mesma transação da alteração. */
export function audit(tx: Prisma.TransactionClient, actor: SessionUser, entry: AuditEntry) {
  return tx.auditLog.create({ data: { ...entry, actorId: actor.id, actorName: actor.name } });
}
