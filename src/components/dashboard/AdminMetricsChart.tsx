"use client";

import React, { useSyncExternalStore } from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from "recharts";

export interface MetricItem {
  name: string;
  count: number;
  color?: string;
}

interface AdminMetricsChartProps {
  peopleData: MetricItem[];
  nextStepsData: MetricItem[];
}

function subscribeToClientReady(): () => void {
  return () => {};
}

function getClientReadySnapshot(): boolean {
  return true;
}

function getServerReadySnapshot(): boolean {
  return false;
}

export function AdminMetricsChart({ peopleData, nextStepsData }: AdminMetricsChartProps) {
  const isMounted = useSyncExternalStore(
    subscribeToClientReady,
    getClientReadySnapshot,
    getServerReadySnapshot,
  );

  if (!isMounted) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="h-64 rounded-2xl bg-white/40 animate-pulse" />
        <div className="h-64 rounded-2xl bg-white/40 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* DISTRIBUIÇÃO DE PESSOAS */}
      <div className="rounded-2xl border border-[#122B4A]/10 bg-[#FFFCF7] p-5 shadow-sm">
        <h4 className="text-sm font-black text-[#0B1D36] mb-1">
          Distribuição da Igreja por Situação
        </h4>
        <p className="text-xs text-[#122B4A]/60 mb-4">
          Composição atual de membros, visitantes e pessoas ativas
        </p>
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={peopleData} margin={{ top: 10, right: 10, left: -20, bottom: 20 }}>
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#122B4A" }} interval={0} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#122B4A" }} />
              <Tooltip
                formatter={(val) => [`${val} pessoas`, "Total"]}
                contentStyle={{
                  borderRadius: "12px",
                  border: "1px solid rgba(18,43,74,0.1)",
                  boxShadow: "0 4px 12px rgba(0,0,0,0.05)",
                  fontSize: "12px",
                }}
              />
              <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                {peopleData.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={entry.color || "#122B4A"} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* STATUS DOS PRÓXIMOS PASSOS */}
      <div className="rounded-2xl border border-[#122B4A]/10 bg-[#FFFCF7] p-5 shadow-sm">
        <h4 className="text-sm font-black text-[#0B1D36] mb-1">
          Acompanhamento dos Próximos Passos
        </h4>
        <p className="text-xs text-[#122B4A]/60 mb-4">
          Execução das ações pastorais e de integração registradas
        </p>
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={nextStepsData} margin={{ top: 10, right: 10, left: -20, bottom: 20 }}>
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#122B4A" }} interval={0} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#122B4A" }} />
              <Tooltip
                formatter={(val) => [`${val} passos`, "Quantidade"]}
                contentStyle={{
                  borderRadius: "12px",
                  border: "1px solid rgba(18,43,74,0.1)",
                  boxShadow: "0 4px 12px rgba(0,0,0,0.05)",
                  fontSize: "12px",
                }}
              />
              <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                {nextStepsData.map((entry, index) => (
                  <Cell key={`cell-step-${index}`} fill={entry.color || "#C4A35A"} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
