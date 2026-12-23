import type { PeriodKey, Segment } from "@vigiasite/api/contracts";
import { formatDateTime } from "../lib/format";
import { PERIODS } from "../lib/labels";

/**
 * As rondas do período, uma barra por fatia. A altura vermelha é a parte das checagens
 * que falhou e a fatia sem checagem vira um traço: dá para ler sem depender de cor.
 */
export function RoundStrip({ segments, period }: { segments: Segment[]; period: PeriodKey }) {
  const checked = segments.filter((segment) => segment.total > 0);
  const failed = checked.filter((segment) => segment.ok < segment.total).length;
  const { slice, label } = PERIODS[period];
  const summary =
    checked.length === 0
      ? "Ainda sem checagens neste período"
      : `Uma barra por ${slice}: ${checked.length - failed} sem falha, ${failed} com falha`;

  return (
    <div>
      <div role="img" aria-label={summary} className="flex h-9 items-end gap-[3px]">
        {segments.map((segment) => (
          <Bar key={segment.start} segment={segment} />
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-sm text-soft" aria-hidden="true">
        <span>{label} atrás</span>
        <span>agora</span>
      </div>
    </div>
  );
}

function Bar({ segment: { start, total, ok } }: { segment: Segment }) {
  if (total === 0) return <span className="h-[3px] flex-1 rounded-full bg-line" />;

  const failures = total - ok;
  // Uma falha em 60 checagens ainda precisa aparecer.
  const failedShare = failures === 0 ? 0 : Math.max(0.28, failures / total);
  return (
    <span
      title={`${formatDateTime(start)}: ${total} checagens, ${failures} com falha`}
      className="flex h-full flex-1 flex-col gap-[2px]"
    >
      {failedShare > 0 && (
        <span className="rounded-[2px] bg-down-fill" style={{ height: `${failedShare * 100}%` }} />
      )}
      {failedShare < 1 && <span className="flex-1 rounded-[2px] bg-up-fill" />}
    </span>
  );
}
