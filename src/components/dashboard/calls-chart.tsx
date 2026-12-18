"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatShortDay } from "@/lib/format";

export function CallsChart({
  data,
}: {
  data: Array<{ date: string; calls: number }>;
}) {
  const chartData = data.map((item) => ({
    ...item,
    label: formatShortDay(item.date),
  }));

  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={chartData}
          margin={{ top: 8, right: 8, left: -22, bottom: 0 }}
        >
          <defs>
            <linearGradient id="callsFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#6366f1" stopOpacity={0.35} />
              <stop offset="100%" stopColor="#6366f1" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            tick={{ fill: "#94a3b8", fontSize: 11 }}
          />
          <YAxis
            allowDecimals={false}
            tickLine={false}
            axisLine={false}
            tick={{ fill: "#94a3b8", fontSize: 11 }}
          />
          <Tooltip
            cursor={{ stroke: "#c7d2fe", strokeWidth: 1 }}
            contentStyle={{
              borderRadius: 10,
              border: "1px solid #e2e8f0",
              boxShadow: "0 8px 24px rgba(15,23,42,0.08)",
              fontSize: 12,
            }}
            formatter={(value) => [`${value} calls`, "Calls"]}
          />
          <Area
            type="monotone"
            dataKey="calls"
            stroke="#6366f1"
            strokeWidth={2}
            fill="url(#callsFill)"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
