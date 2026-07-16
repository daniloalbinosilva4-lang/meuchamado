"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type AdminChartItem = {
  giftName: string;
  count: number;
};

type AdminChartProps = {
  data: AdminChartItem[];
};

type TooltipPayloadItem = {
  value?: number;
  payload?: AdminChartItem;
};

type CustomTooltipProps = {
  active?: boolean;
  payload?: TooltipPayloadItem[];
};

function CustomTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  const item = payload[0]?.payload;

  if (!item) {
    return null;
  }

  return (
    <div className="rounded-xl border border-[#122B4A]/10 bg-[#FFFCF7] px-4 py-3 shadow-lg">
      <p className="text-sm font-extrabold text-[#0B1D36]">
        {item.giftName}
      </p>

      <p className="mt-1 text-xs font-semibold text-[#122B4A]/65">
        {item.count} {item.count === 1 ? "participante" : "participantes"}
      </p>
    </div>
  );
}

export default function AdminChart({ data }: AdminChartProps) {
  if (!data || data.length === 0) {
    return (
      <div className="flex min-h-[280px] items-center justify-center rounded-2xl border border-dashed border-[#122B4A]/15 bg-[#F6F2E9] px-6 text-center">
        <div>
          <p className="font-extrabold text-[#0B1D36]">
            Ainda não existem dados suficientes
          </p>

          <p className="mt-2 text-sm leading-6 text-[#122B4A]/60">
            O gráfico será exibido quando houver resultados de testes
            disponíveis.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[340px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          margin={{
            top: 10,
            right: 10,
            left: -20,
            bottom: 55,
          }}
        >
          <CartesianGrid
            stroke="#122B4A"
            strokeOpacity={0.08}
            vertical={false}
          />

          <XAxis
            dataKey="giftName"
            interval={0}
            angle={-35}
            textAnchor="end"
            height={80}
            tick={{
              fill: "#475569",
              fontSize: 11,
              fontWeight: 600,
            }}
            axisLine={{
              stroke: "#CBD5E1",
            }}
            tickLine={false}
          />

          <YAxis
            allowDecimals={false}
            tick={{
              fill: "#64748B",
              fontSize: 11,
            }}
            axisLine={false}
            tickLine={false}
          />

          <Tooltip
            content={<CustomTooltip />}
            cursor={{
              fill: "#122B4A",
              fillOpacity: 0.04,
            }}
          />

          <Bar
            dataKey="count"
            fill="#C4A35A"
            radius={[8, 8, 0, 0]}
            maxBarSize={56}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}