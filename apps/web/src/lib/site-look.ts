import type { SiteSummary } from "@vigiasite/api/contracts";
import { CircleCheck, CircleDashed, CircleX, TriangleAlert, type LucideIcon } from "lucide-react";

type Look = { label: string; Icon: LucideIcon; text: string; ring: string };

export function siteLook(site: Pick<SiteSummary, "status" | "confirmingFailure">): Look {
  if (site.status === "DOWN") {
    return { label: "Fora do ar", Icon: CircleX, text: "text-down", ring: "border-down-fill" };
  }
  if (site.confirmingFailure) {
    return {
      label: "Confirmando falha",
      Icon: TriangleAlert,
      text: "text-warn",
      ring: "border-warn-fill",
    };
  }
  if (site.status === "UP") {
    return { label: "No ar", Icon: CircleCheck, text: "text-up", ring: "border-line" };
  }
  return {
    label: "Aguardando checagem",
    Icon: CircleDashed,
    text: "text-soft",
    ring: "border-line",
  };
}
