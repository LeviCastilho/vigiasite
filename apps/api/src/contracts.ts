/**
 * Formato das respostas da API. O painel importa estes tipos, então mudar uma
 * resposta sem ajustar a tela quebra o typecheck. Datas viajam em ISO 8601 (UTC).
 */

export type Role = "ADMIN" | "CLIENT";
export type SiteStatus = "PENDING" | "UP" | "DOWN";
export type TicketStatus = "OPEN" | "IN_PROGRESS" | "WAITING_CLIENT" | "DONE";
export type TicketPriority = "LOW" | "NORMAL" | "HIGH";
export type PeriodKey = "24h" | "7d" | "30d";
export type IntervalMinutes = 1 | 5 | 15;

export type ApiErrorBody = {
  error: {
    code: string;
    /** Em português, pronta para mostrar na tela. */
    message: string;
    /** Mensagem por campo, quando o problema é no formulário. */
    fields?: Record<string, string>;
  };
};

export type SessionUser = {
  id: number;
  name: string;
  email: string;
  role: Role;
  clientId: number | null;
  isDemo: boolean;
};

/** Conta de senha pública, que só existe na demonstração. */
export type DemoAccount = { role: Role; email: string; password: string };

export type ClientRef = { id: number; name: string };

/** Fatia do período: quantas checagens houve e quantas deram certo. */
export type Segment = { start: string; total: number; ok: number };

export type SeriesPoint = Segment & { averageMs: number | null };

export type SiteSummary = {
  id: number;
  name: string;
  url: string;
  client: ClientRef;
  intervalMinutes: IntervalMinutes;
  status: SiteStatus;
  /** A última checagem falhou, mas ainda falta a segunda para confirmar a queda. */
  confirmingFailure: boolean;
  downSince: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
  sslExpiresAt: string | null;
  availability: number | null;
  averageResponseMs: number | null;
  segments: Segment[];
};

export type IncidentItem = {
  id: number;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number;
  error: string;
};

export type SiteDetail = SiteSummary & {
  slug: string;
  /** Falso para cliente e, na demonstração, para os sites de exemplo. */
  editable: boolean;
  /** Site fictício da demonstração, com medições inventadas. */
  simulated: boolean;
  whatsappNumber: string | null;
  whatsappMessage: string | null;
  whatsappClicksThisMonth: number;
  lastStatusCode: number | null;
  lastResponseMs: number | null;
  series: SeriesPoint[];
  incidents: IncidentItem[];
};

export type ClientItem = ClientRef & {
  sites: { id: number; name: string }[];
  openTickets: number;
  users: { id: number; name: string; email: string; isDemo: boolean }[];
};

export type TicketSummary = {
  id: number;
  title: string;
  status: TicketStatus;
  priority: TicketPriority;
  client: ClientRef;
  siteName: string | null;
  comments: number;
  createdAt: string;
  updatedAt: string;
};

export type TicketDetail = TicketSummary & {
  description: string;
  openedBy: string | null;
  resolution: string | null;
  closedAt: string | null;
  thread: { id: number; author: string; role: Role | null; body: string; createdAt: string }[];
  history: { id: string; actor: string; from: TicketStatus; to: TicketStatus; at: string }[];
};

export type ReportTotals = {
  availability: number | null;
  averageResponseMs: number | null;
  incidents: number;
  downtimeSeconds: number;
  /** Nulo quando o site não usa o link rastreável. */
  whatsappClicks: number | null;
};

export type MonthlyReport = {
  client: ClientRef;
  /** AAAA-MM */
  month: string;
  /** O mês ainda não acabou: os números são parciais. */
  partial: boolean;
  generatedAt: string;
  totals: ReportTotals;
  sites: (ReportTotals & {
    id: number;
    name: string;
    url: string;
    incidentList: IncidentItem[];
  })[];
  adjustments: {
    id: number;
    title: string;
    resolution: string | null;
    siteName: string | null;
    closedAt: string;
  }[];
};
