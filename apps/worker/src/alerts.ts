import { logger, TIME_ZONE, type PrismaClient } from "@vigiasite/core";
import { formatDuration } from "@vigiasite/core/format";
import nodemailer from "nodemailer";
import type { WorkerEnv } from "./env";

export type Alert = { subject: string; text: string };

export type AlertChannel = {
  name: string;
  send(alert: Alert): Promise<unknown>;
};

/** Monta só os canais que estão configurados. Lista vazia é um caso normal. */
export function createChannels(env: WorkerEnv): AlertChannel[] {
  const channels: AlertChannel[] = [];

  if (env.SMTP_HOST && env.ALERT_EMAIL_FROM && env.ALERT_EMAIL_TO) {
    const transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
    });
    channels.push({
      name: "e-mail",
      send: ({ subject, text }) =>
        transport.sendMail({ from: env.ALERT_EMAIL_FROM, to: env.ALERT_EMAIL_TO, subject, text }),
    });
  }

  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
    channels.push({
      name: "telegram",
      send: async ({ subject, text }) => {
        const response = await fetch(
          `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: `${subject}\n${text}` }),
            signal: AbortSignal.timeout(10_000),
          },
        );
        if (!response.ok) throw new Error(`O Telegram respondeu ${response.status}`);
      },
    });
  }

  return channels;
}

/**
 * Envia os avisos que faltam para um site: um de queda e um de recuperação por
 * incidente. A marcação no banco vem antes do envio e só um processo consegue
 * fazê-la, então o mesmo aviso não sai duas vezes nem com dois workers.
 *
 * Site da demonstração só avisa no log: qualquer visitante pode cadastrar um quebrado.
 */
export async function sendPendingAlerts(
  prisma: PrismaClient,
  siteId: number,
  channels: AlertChannel[],
): Promise<void> {
  const pending = await prisma.incident.findMany({
    where: {
      siteId,
      OR: [
        { endedAt: null, downAlertedAt: null },
        { endedAt: { not: null }, recoveryAlertedAt: null },
      ],
    },
    include: {
      site: { select: { name: true, url: true, client: { select: { isDemo: true } } } },
    },
    orderBy: { startedAt: "asc" },
  });

  for (const incident of pending) {
    const field = incident.endedAt ? "recoveryAlertedAt" : "downAlertedAt";
    const claim = await prisma.incident.updateMany({
      where: { id: incident.id, [field]: null },
      data: { [field]: new Date() },
    });
    if (claim.count === 0) continue;

    const { isDemo } = incident.site.client;
    const delivered = await deliver(buildAlert(incident), isDemo ? [] : channels);
    // Se nenhum canal funcionou, desmarca para tentar de novo na próxima checagem.
    if (!delivered) {
      await prisma.incident.update({ where: { id: incident.id }, data: { [field]: null } });
    }
  }
}

async function deliver(alert: Alert, channels: AlertChannel[]): Promise<boolean> {
  logger.warn(`[alerta] ${alert.subject}`, { canais: channels.map((channel) => channel.name) });
  if (channels.length === 0) return true;

  const results = await Promise.allSettled(channels.map((channel) => channel.send(alert)));
  results.forEach((result, index) => {
    if (result.status === "rejected") {
      logger.error(`Falha ao avisar por ${channels[index]!.name}`, {
        motivo: (result.reason as Error).message,
      });
    }
  });
  return results.some((result) => result.status === "fulfilled");
}

function buildAlert(incident: {
  startedAt: Date;
  endedAt: Date | null;
  durationSeconds: number | null;
  error: string;
  site: { name: string; url: string };
}): Alert {
  const { name, url } = incident.site;
  const since = formatDateTime(incident.startedAt);

  if (incident.endedAt) {
    return {
      subject: `${name} voltou ao ar`,
      text: `Ficou fora por ${formatDuration(incident.durationSeconds ?? 0)}, desde ${since}.\n${url}`,
    };
  }
  return {
    subject: `${name} está fora do ar`,
    text: `Desde ${since}. Motivo: ${incident.error}.\n${url}`,
  };
}

function formatDateTime(date: Date): string {
  return date.toLocaleString("pt-BR", {
    timeZone: TIME_ZONE,
    dateStyle: "short",
    timeStyle: "short",
  });
}
