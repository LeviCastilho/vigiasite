/** Formatação usada tanto no painel quanto nos alertas. Sem dependência de Node. */

/** Duração curta e legível: "45 s", "12 min", "3 h 05 min", "2 d 4 h". */
export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  if (seconds < 60) return `${seconds} s`;

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ${String(minutes % 60).padStart(2, "0")} min`;

  return `${Math.floor(hours / 24)} d ${hours % 24} h`;
}
