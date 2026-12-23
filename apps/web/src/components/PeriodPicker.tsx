import type { PeriodKey } from "@vigiasite/api/contracts";
import { PERIODS } from "../lib/labels";

export function PeriodPicker({
  value,
  onChange,
}: {
  value: PeriodKey;
  onChange: (period: PeriodKey) => void;
}) {
  return (
    <fieldset className="flex w-fit rounded-md border border-line p-1">
      <legend className="sr-only">Período</legend>
      {(Object.keys(PERIODS) as PeriodKey[]).map((period) => (
        <label
          key={period}
          className="flex min-h-9 cursor-pointer items-center rounded px-3.5 font-semibold text-soft transition-colors hover:text-ink has-checked:bg-raised has-checked:text-ink has-focus-visible:outline-2 has-focus-visible:outline-signal"
        >
          <input
            type="radio"
            name="period"
            value={period}
            checked={value === period}
            onChange={() => onChange(period)}
            className="sr-only"
          />
          {PERIODS[period].label}
        </label>
      ))}
    </fieldset>
  );
}
