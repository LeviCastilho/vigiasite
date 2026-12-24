import type { PeriodKey, Role, TicketPriority, TicketStatus } from "@vigiasite/api/contracts";

export const ROLE: Record<Role, string> = { ADMIN: "administrador", CLIENT: "cliente" };

export const TICKET_STATUS: Record<TicketStatus, string> = {
  OPEN: "Aberto",
  IN_PROGRESS: "Em andamento",
  WAITING_CLIENT: "Aguardando cliente",
  DONE: "Concluído",
};

export const TICKET_PRIORITY: Record<TicketPriority, string> = {
  LOW: "Baixa",
  NORMAL: "Normal",
  HIGH: "Alta",
};

export const PERIODS: Record<PeriodKey, { label: string; long: string; slice: string }> = {
  "24h": { label: "24 horas", long: "nas últimas 24 horas", slice: "hora" },
  "7d": { label: "7 dias", long: "nos últimos 7 dias", slice: "faixa de 6 horas" },
  "30d": { label: "30 dias", long: "nos últimos 30 dias", slice: "dia" },
};
