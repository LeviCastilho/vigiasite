import type { PeriodKey, SeriesPoint } from "@vigiasite/api/contracts";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatDateTime, formatMs } from "../lib/format";
import { PERIODS } from "../lib/labels";

/** De quantos em quantos pontos o eixo de tempo ganha um rótulo. */
const TICK_EVERY: Record<PeriodKey, number> = { "24h": 16, "7d": 12, "30d": 20 };

export function ResponseChart({ series, period }: { series: SeriesPoint[]; period: PeriodKey }) {
  const points = series.map((point) => ({ ...point, failures: point.total - point.ok }));
  const ticks = points.filter((_, index) => index % TICK_EVERY[period] === 0).map((p) => p.start);
  const failures = failureRanges(points);

  return (
    <figure>
      <div className="h-72">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={points}
            margin={{ top: 8, right: 12, bottom: 0, left: 0 }}
            title={`Tempo de resposta ${PERIODS[period].long}`}
          >
            <CartesianGrid vertical={false} stroke="var(--color-line)" />
            {failures.map(([from, to]) => (
              <ReferenceArea
                key={from}
                x1={from}
                x2={to}
                fill="var(--color-down-fill)"
                fillOpacity={0.22}
                stroke="var(--color-down-fill)"
                strokeOpacity={0.6}
              />
            ))}
            <XAxis
              dataKey="start"
              ticks={ticks}
              interval="equidistantPreserveStart"
              minTickGap={14}
              tickFormatter={(start: string) => tickLabel(start, period)}
              tick={{ fill: "var(--color-soft)", fontSize: 14 }}
              tickLine={false}
              axisLine={{ stroke: "var(--color-line)" }}
              tickMargin={8}
              height={32}
            />
            <YAxis
              width={64}
              tickFormatter={(value: number) => formatMs(value)}
              tick={{ fill: "var(--color-soft)", fontSize: 14 }}
              tickLine={false}
              axisLine={false}
              domain={[0, "auto"]}
            />
            <Tooltip
              content={<PointTooltip />}
              cursor={{ stroke: "var(--color-soft)", strokeWidth: 1 }}
              isAnimationActive={false}
            />
            <Line
              dataKey="averageMs"
              stroke="var(--color-chart)"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              dot={(props: DotProps) => <LonelyDot key={props.index} {...props} points={points} />}
              activeDot={{ r: 5, fill: "var(--color-chart)", stroke: "var(--color-panel)" }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      {failures.length > 0 && (
        <figcaption className="mt-3 flex items-center gap-2 text-sm text-soft">
          <span className="h-3 w-5 border-x border-down-fill bg-down-fill/25" aria-hidden="true" />
          Faixa vermelha: houve falha na checagem.
        </figcaption>
      )}
      <SeriesTable points={points} />
    </figure>
  );
}

type Point = SeriesPoint & { failures: number };
type DotProps = { cx?: number; cy?: number; index?: number };

/** Uma medição sem vizinhas não forma linha. Vira ponto, para não sumir. */
function LonelyDot({ cx, cy, index = 0, points }: DotProps & { points: Point[] }) {
  const hasNeighbor = points[index - 1]?.averageMs != null || points[index + 1]?.averageMs != null;
  if (hasNeighbor || cy == null || points[index]?.averageMs == null) return null;
  return <circle cx={cx} cy={cy} r={4} fill="var(--color-chart)" />;
}

function PointTooltip({ active, payload }: { active?: boolean; payload?: { payload: Point }[] }) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className="rounded-md border border-line bg-raised px-3 py-2 shadow-lg">
      <p className="text-lg font-semibold">{formatMs(point.averageMs)}</p>
      <p className="text-sm text-soft">{formatDateTime(point.start)}</p>
      {point.failures > 0 && (
        <p className="text-sm text-down">
          {point.failures} de {point.total} checagens falharam
        </p>
      )}
    </div>
  );
}

function SeriesTable({ points }: { points: Point[] }) {
  const measured = points.filter((point) => point.total > 0);
  if (measured.length === 0) return null;
  return (
    <details className="mt-4">
      <summary className="w-fit rounded text-signal">Ver os números em tabela</summary>
      <div className="mt-3 max-h-80 overflow-auto">
        <table className="w-full text-left tabular-nums">
          <thead className="text-soft">
            <tr>
              <th className="py-1.5 pr-4 font-semibold">Início</th>
              <th className="py-1.5 pr-4 font-semibold">Resposta média</th>
              <th className="py-1.5 font-semibold">Falhas</th>
            </tr>
          </thead>
          <tbody>
            {measured.map((point) => (
              <tr key={point.start} className="border-t border-line">
                <td className="py-1.5 pr-4">{formatDateTime(point.start)}</td>
                <td className="py-1.5 pr-4">{formatMs(point.averageMs)}</td>
                <td className="py-1.5">
                  {point.failures} de {point.total}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** Junta pontos vizinhos com falha em uma faixa só. */
function failureRanges(points: Point[]): [string, string][] {
  const ranges: [string, string][] = [];
  points.forEach((point, index) => {
    if (point.failures === 0) return;
    const next = points[index + 1]?.start ?? point.start;
    const continues = (points[index - 1]?.failures ?? 0) > 0;
    if (continues) ranges.at(-1)![1] = next;
    else ranges.push([point.start, next]);
  });
  return ranges;
}

function tickLabel(start: string, period: PeriodKey): string {
  const options: Intl.DateTimeFormatOptions =
    period === "24h"
      ? { hour: "2-digit", minute: "2-digit" }
      : { day: "2-digit", month: "2-digit" };
  return new Date(start).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", ...options });
}
