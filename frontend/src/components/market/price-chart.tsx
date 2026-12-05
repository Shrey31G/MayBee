"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatDateTime } from "@/lib/format";
import type { Trade } from "@/lib/types";

// The YES price after every trade, oldest to newest. A step line: the price
// holds until the next trade changes it. The chart itself stays still.
export function PriceChart({ trades }: { trades: Trade[] }) {
  if (trades.length === 0) {
    return (
      <div className="grid h-64 place-items-center rounded-md border border-dashed text-muted-foreground">
        No trades yet. The chart starts with the first one.
      </div>
    );
  }

  const points = [...trades]
    .reverse()
    .map((t) => ({ time: new Date(t.created_at).getTime(), price: t.yes_price }));
  const last = points[points.length - 1];

  return (
    <figure className="h-64" aria-label={`YES price over time, last trade ${last.price} cents`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
          <CartesianGrid stroke="rgb(241 241 239 / 0.08)" vertical={false} />
          <XAxis
            dataKey="time"
            type="number"
            scale="time"
            domain={["dataMin", "dataMax"]}
            tickFormatter={(t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
            tick={{ fill: "#9a9b96", fontSize: 13 }}
            axisLine={false}
            tickLine={false}
            minTickGap={48}
          />
          <YAxis
            domain={[0, 100]}
            ticks={[0, 25, 50, 75, 100]}
            tickFormatter={(v: number) => `${v}¢`}
            tick={{ fill: "#9a9b96", fontSize: 13 }}
            axisLine={false}
            tickLine={false}
            width={48}
          />
          <Tooltip
            cursor={{ stroke: "rgb(241 241 239 / 0.3)" }}
            contentStyle={{ background: "#262626", border: "1px solid rgb(241 241 239 / 0.13)", borderRadius: 6, color: "#f1f1ef" }}
            labelFormatter={(t) => formatDateTime(new Date(Number(t)).toISOString())}
            formatter={(value) => [`${value}¢`, "YES price"]}
          />
          <Line type="stepAfter" dataKey="price" stroke="#8fa68e" strokeWidth={2} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </figure>
  );
}
