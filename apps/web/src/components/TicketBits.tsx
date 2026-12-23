import type { TicketPriority, TicketStatus } from "@vigiasite/api/contracts";
import {
  CircleCheck,
  CircleDot,
  CirclePause,
  Flag,
  Hourglass,
  type LucideIcon,
} from "lucide-react";
import { TICKET_PRIORITY, TICKET_STATUS } from "../lib/labels";

const LOOK: Record<TicketStatus, { Icon: LucideIcon; color: string }> = {
  OPEN: { Icon: CircleDot, color: "text-signal" },
  IN_PROGRESS: { Icon: Hourglass, color: "text-ink" },
  WAITING_CLIENT: { Icon: CirclePause, color: "text-warn" },
  DONE: { Icon: CircleCheck, color: "text-up" },
};

export function TicketStatusBadge({ status }: { status: TicketStatus }) {
  const { Icon, color } = LOOK[status];
  return (
    <span className={`inline-flex items-center gap-1.5 font-semibold ${color}`}>
      <Icon className="size-4 shrink-0" strokeWidth={2.4} aria-hidden="true" />
      {TICKET_STATUS[status]}
    </span>
  );
}

export function PriorityLabel({ priority }: { priority: TicketPriority }) {
  if (priority !== "HIGH") return <span>Prioridade {TICKET_PRIORITY[priority].toLowerCase()}</span>;
  return (
    <span className="inline-flex items-center gap-1.5 text-warn">
      <Flag className="size-4" aria-hidden="true" />
      Prioridade alta
    </span>
  );
}
