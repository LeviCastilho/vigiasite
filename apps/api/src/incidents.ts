import type { IncidentModel } from "@vigiasite/core";
import type { IncidentItem } from "./contracts";

export function toIncidentItem(incident: IncidentModel): IncidentItem {
  const end = incident.endedAt ?? new Date();
  return {
    id: incident.id,
    startedAt: incident.startedAt.toISOString(),
    endedAt: incident.endedAt?.toISOString() ?? null,
    durationSeconds:
      incident.durationSeconds ?? Math.round((end.getTime() - incident.startedAt.getTime()) / 1000),
    error: incident.error,
  };
}
