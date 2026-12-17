import {
  ResponsiveContainer,
  LineChart,
  Legend,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  BarChart,
  Bar,
} from "recharts";
import type { PingSnapshot } from "./metrics";

const charts = [
  ["Availability (%)", ["availability"]],
  [
    "Clients",
    [
      "anonymousClientsLast60s",
      "tokenClientsLast60s",
      "priorityClientsLast60s",
    ],
  ],
  ["Active requests", ["activeRequestsLast60s"]],
  ["Responses", ["success200", "errorsTotal", "timeouts"]],
  ["Tokens", ["inputTokens", "outputTokens"]],
] as const;
const colors = ["var(--accent)", "#8882e9", "#df9443"];
export default function Analytics({ history }: { history: PingSnapshot[] }) {
  const latest = history.at(-1);
  if (!latest) return <p>Waiting for data…</p>;
  const points = history.map((p) => ({
    ...p,
    availability: p.activeModelCount
      ? Math.round(p.averageAvailability * 1000) / 10
      : null,
  }));
  const top = latest.models.filter((m) => m.totalRequests).slice(0, 10);
  return (
    <>
      <p>
        Rolling 60-second metrics sampled from {history[0].timeLabel} to{" "}
        {latest.timeLabel}.
      </p>
      <div className="charts">
        {charts.map(([title, keys]) => (
          <section key={title}>
            <h3>{title}</h3>
            <ResponsiveContainer width="100%" height={155}>
              <LineChart data={points}>
                <XAxis
                  dataKey="collectedAt"
                  type="number"
                  domain={["dataMin", "dataMax"]}
                  tickFormatter={(t) => new Date(t).toTimeString().slice(0, 8)}
                  minTickGap={42}
                />
                <YAxis
                  width={48}
                  tickFormatter={(v) =>
                    Intl.NumberFormat("en", { notation: "compact" }).format(v)
                  }
                />
                <Tooltip
                  labelFormatter={(t) =>
                    new Date(Number(t)).toTimeString().slice(0, 8)
                  }
                  contentStyle={{ background: "var(--bg)" }}
                />
                {keys.length > 1 && <Legend iconType="plainline" />}
                {keys.map((key, i) => (
                  <Line
                    key={key}
                    name={key
                      .replace("ClientsLast60s", "")
                      .replace("Last60s", "")
                      .replace("success200", "successes")
                      .replace("errorsTotal", "errors")
                      .replace(/([A-Z])/g, " $1")
                      .toLowerCase()}
                    dataKey={key}
                    stroke={colors[i]}
                    strokeWidth={2}
                    dot={points.length === 1}
                    isAnimationActive={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </section>
        ))}
        <section>
          <h3>Requests by model · top 10</h3>
          {top.length ? (
            <ResponsiveContainer width="100%" height={155}>
              <BarChart data={top}>
                <XAxis dataKey="shortModel" minTickGap={10} />
                <YAxis width={48} />
                <Tooltip
                  labelFormatter={(_, payload) => payload[0]?.payload.model}
                  contentStyle={{ background: "var(--bg)" }}
                />
                <Bar
                  dataKey="totalRequests"
                  name="Requests"
                  fill="var(--accent)"
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <p>No requests</p>
          )}
        </section>
      </div>
    </>
  );
}
