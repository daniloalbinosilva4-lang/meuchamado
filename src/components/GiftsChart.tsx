"use client";

import {
  useMemo,
  useSyncExternalStore,
} from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type GiftsChartItem = {
  name: string;
  percentage: number;
};

type GiftsChartProps = {
  data: GiftsChartItem[];
};

function subscribeToClientReady(): () => void {
  return () => {};
}

function getClientReadySnapshot(): boolean {
  return true;
}

function getServerReadySnapshot(): boolean {
  return false;
}

function normalizePercentage(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }

  return Math.max(0, Math.min(100, Math.round(value)));
}

export default function GiftsChart({
  data,
}: GiftsChartProps) {
  const isMounted = useSyncExternalStore(
    subscribeToClientReady,
    getClientReadySnapshot,
    getServerReadySnapshot,
  );

  const normalizedData = useMemo(
    () =>
      data.map((item) => ({
        name: item.name,
        percentage: normalizePercentage(
          item.percentage,
        ),
      })),
    [data],
  );

  if (normalizedData.length === 0) {
    return (
      <div className="flex min-h-64 items-center justify-center rounded-2xl bg-slate-50 px-5 text-center">
        <p className="text-sm font-medium text-slate-500">
          Nenhum resultado disponível para exibição.
        </p>
      </div>
    );
  }

  /*
   * ResponsiveContainer depende das dimensões do navegador.
   * Aguardamos a montagem para evitar divergência entre
   * a renderização do servidor e a do cliente.
   */
  if (!isMounted) {
    return (
      <div className="min-h-[200px] animate-pulse rounded-2xl bg-slate-100" />
    );
  }

  const chartHeight = Math.max(
    200,
    normalizedData.length * 36,
  );

  return (
    <div
      className="w-full overflow-x-auto"
      role="img"
      aria-label="Gráfico com a porcentagem dos dons espirituais"
    >
      <div className="min-w-[280px]">
        <ResponsiveContainer
          width="100%"
          height={chartHeight}
        >
          <BarChart
            data={normalizedData}
            layout="vertical"
            margin={{
              top: 8,
              right: 45,
              bottom: 8,
              left: 20,
            }}
          >
            <CartesianGrid
              strokeDasharray="3 3"
              horizontal={false}
              stroke="#E2E8F0"
            />

            <XAxis
              type="number"
              domain={[0, 100]}
              tickCount={6}
              tickFormatter={(value) => `${value}%`}
              tick={{
                fill: "#64748B",
                fontSize: 12,
              }}
              axisLine={{
                stroke: "#CBD5E1",
              }}
              tickLine={false}
            />

            <YAxis
              type="category"
              dataKey="name"
              width={145}
              tick={{
                fill: "#334155",
                fontSize: 12,
                fontWeight: 600,
              }}
              axisLine={false}
              tickLine={false}
            />

            <Tooltip
              cursor={{
                fill: "rgba(245, 158, 11, 0.08)",
              }}
              contentStyle={{
                borderRadius: 12,
                border: "1px solid #E2E8F0",
                backgroundColor: "#FFFFFF",
                boxShadow:
                  "0 10px 30px rgba(15, 23, 42, 0.10)",
              }}
              formatter={(value) => [
                `${Number(value)}%`,
                "Afinidade",
              ]}
            />

            <Bar
              dataKey="percentage"
              name="Afinidade"
              radius={[0, 8, 8, 0]}
              maxBarSize={20}
            >
              {normalizedData.map((item, index) => (
                <Cell
                  key={`${item.name}-${index}`}
                  fill={
                    index === 0
                      ? "#F59E0B"
                      : "#0F172A"
                  }
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
