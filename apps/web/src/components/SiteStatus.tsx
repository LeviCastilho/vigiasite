import type { SiteSummary } from "@vigiasite/api/contracts";
import { siteLook } from "../lib/site-look";

/** Status sempre com ícone e palavra. A cor só reforça. */
export function SiteStatusBadge({
  site,
  className = "",
}: {
  site: Pick<SiteSummary, "status" | "confirmingFailure">;
  className?: string;
}) {
  const { label, Icon, text } = siteLook(site);
  return (
    <span className={`inline-flex items-center gap-2 font-semibold ${text} ${className}`}>
      <Icon className="size-5 shrink-0" strokeWidth={2.4} aria-hidden="true" />
      {label}
    </span>
  );
}
