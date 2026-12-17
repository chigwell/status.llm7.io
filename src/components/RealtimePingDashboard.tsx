import { lazy, Suspense, useState } from "react";
import {
  useRealtimePingMetrics,
  type PingSnapshot,
  type ModelSnapshot,
} from "./metrics";
import "./RealtimePingDashboard.css";

const Analytics = lazy(() => import("./Analytics"));
const hasIssue = (m: ModelSnapshot) =>
  m.attempts > 0 &&
  (!m.routingHealthy || (m.success200 === 0 && m.errorsTotal > 0));

function modelRank(model: ModelSnapshot) {
  if (!model.attempts) return 2;
  return hasIssue(model) ? 1 : 0;
}

function getHealth(
  latest: PingSnapshot | null,
  error: string | null,
): {
  label: string;
  tone: "good" | "warn" | "bad" | "idle";
} {
  if (error) {
    return {
      label: latest ? "Updates interrupted" : "Status unavailable",
      tone: "warn",
    };
  }

  if (!latest) {
    return {
      label: "Checking status…",
      tone: "idle",
    };
  }

  if (!latest.activeModelCount) {
    return {
      label: "No recent activity",
      tone: "idle",
    };
  }

  if (latest.success200 === 0 && latest.errorsTotal > 0) {
    return {
      label: "No successful model responses",
      tone: "bad",
    };
  }

  if (
    latest.averageAvailability < 0.4 ||
    latest.errorRate >= 0.35 ||
    latest.timeoutRate >= 0.25
  ) {
    return {
      label: "Severe degradation",
      tone: "bad",
    };
  }

  if (latest.averageAvailability < 0.7 || latest.models.some(hasIssue)) {
    return {
      label: "Partially degraded",
      tone: "warn",
    };
  }

  return {
    label: "Systems operational",
    tone: "good",
  };
}

const icons = {
  sun: "M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0",
  moon: "M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6",
  good: "M5 12l5 5L20 7",
  warn: "M12 5v9m0 4v1",
  bad: "M6 6l12 12M6 18L18 6",
  idle: "M5 12h14",
  arrow: "M6 18L18 6M6 6h12v12",
  chart: "M4 20V11m8 9V4m8 16v-6",
};
function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[name]} />
    </svg>
  );
}
function Row({ model: m }: { model: ModelSnapshot }) {
  const status = !m.attempts
    ? "No data"
    : hasIssue(m)
      ? "Degraded"
      : "Available";
  const latency = m.averageResponseTimeSeconds;
  return (
    <tr>
      <th scope="row">{m.model}</th>
      <td
        title={!m.attempts ? "No requests in the last 60 seconds" : undefined}
      >
        <span
          className={
            status === "No data"
              ? "idle"
              : status === "Available"
                ? "good"
                : "warn"
          }
        >
          <i />
          {status}
        </span>
      </td>
      <td data-label="Avg. response">
        {m.attempts && m.responseTimeSamples && latency > 0
          ? latency < 1
            ? Math.round(latency * 1000) + " ms"
            : latency.toFixed(2) + " s"
          : "—"}
      </td>
      <td data-label="Success">
        {m.attempts && m.totalRequests
          ? (100 * m.successRate).toFixed(1) + "%"
          : "—"}
      </td>
    </tr>
  );
}

export function RealtimePingDashboard({ endpoint }: { endpoint: string }) {
  const [dark, setDark] = useState(
    () => document.documentElement.dataset.theme === "dark",
  );
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const [expanded, setExpanded] = useState(false);
  const [retry, setRetry] = useState(0);
  const { latest, history, error } = useRealtimePingMetrics({
    endpoint,
    intervalMs: 1000,
    renderIntervalMs: 1000,
    maxPoints: 61,
    retry,
  });
  const health = getHealth(latest, error);
  const models = latest?.models ?? [];
  const issues = models.filter(hasIssue).length;
  const active = latest?.activeModelCount ?? 0;
  const visible = models
    .filter(
      (m) =>
        m.model.toLowerCase().includes(query.trim().toLowerCase()) &&
        (filter === "All" || (filter === "Active" ? m.attempts : hasIssue(m))),
    )
    .sort(
      (a, b) => modelRank(a) - modelRank(b) || a.model.localeCompare(b.model),
    );
  const counts = { All: models.length, Active: active, Degraded: issues };
  const themeLabel = dark ? "Use light theme" : "Use dark theme";
  return (
    <>
      <header>
        <div className="brand">
          <img src="/llm7.png" alt="" width="44" height="44" />
          LLM7 <span>/</span> <h1>Status</h1>
        </div>
        <nav>
          <a href="#analytics" onClick={() => setExpanded(true)}>
            <Icon name="chart" />
            Analytics
          </a>
          <button
            aria-label={themeLabel}
            title={themeLabel}
            onClick={() => {
              const theme = dark ? "light" : "dark";
              document.documentElement.dataset.theme = theme;
              setDark(!dark);
              try {
                localStorage.setItem("theme", theme);
              } catch {
                /* Storage may be disabled. */
              }
            }}
          >
            <Icon name={dark ? "sun" : "moon"} />
          </button>
        </nav>
      </header>
      <section className={"summary " + health.tone}>
        <div className="symbol">
          <Icon name={health.tone} />
        </div>
        <div>
          <h2 role="status">{health.label}</h2>
          <p>
            {latest
              ? `${active - issues} available · ${issues} degraded · ${models.length - active} idle`
              : error
                ? "Could not retrieve model data."
                : "Waiting for the first response"}
          </p>
        </div>
        <aside>
          {!latest && !error && <span>Updating…</span>}
          {latest && (
            <span>
              {error ? "Last updated" : "Updated"} {latest.timeLabel}
            </span>
          )}
          {error && (
            <button onClick={() => setRetry((n) => n + 1)}>Retry now</button>
          )}
        </aside>
      </section>
      <Totals snapshot={latest} />
      <div className="trends">
        <Trend
          title="Active requests"
          points={history}
          metric="activeRequestsLast60s"
        />
        <Trend
          title="Availability"
          points={history}
          metric="averageAvailability"
        />
      </div>
      <section aria-label="Models">
        <div className="heading">
          <h2>Models</h2>
          <span>Last 60 seconds</span>
        </div>
        <div className="tools">
          <div className="filters">
            {Object.entries(counts).map(([label, count]) => (
              <button
                key={label}
                aria-pressed={filter === label}
                onClick={() => setFilter(label)}
              >
                {label} <small>{latest ? count : "–"}</small>
              </button>
            ))}
          </div>
          <label>
            <Icon name="search" />
            <input
              type="search"
              aria-label="Search models"
              placeholder="Search models"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        </div>
        <table aria-label="Model status" aria-busy={!latest && !error}>
          <thead>
            <tr>
              <th>Model</th>
              <th>Status</th>
              <th>Avg. response</th>
              <th>Success</th>
            </tr>
          </thead>
          <tbody>
            {!latest && !error
              ? Array.from({ length: 8 }, (_, i) => (
                  <tr aria-hidden="true" key={i} className="placeholder">
                    <th>
                      <b />
                    </th>
                    <td>
                      <b />
                    </td>
                    <td>
                      <b />
                    </td>
                    <td>
                      <b />
                    </td>
                  </tr>
                ))
              : visible.map((m) => <Row key={m.model} model={m} />)}
          </tbody>
        </table>
        {!visible.length && (latest || error) && (
          <p className="empty">
            {!latest
              ? "Waiting for a successful update."
              : !models.length
                ? "No models reported."
                : query
                  ? "No matching models."
                  : filter === "Active"
                    ? "No requests in the last minute."
                    : "No degraded models reported."}
          </p>
        )}
      </section>
      <details
        id="analytics"
        open={expanded}
        onToggle={(e) => setExpanded(e.currentTarget.open)}
      >
        <summary>Analytics</summary>
        {expanded && (
          <Suspense fallback={<p>Loading charts…</p>}>
            <Analytics history={history} />
          </Suspense>
        )}
      </details>
      <footer>
        <a href="https://llm7.io">
          LLM7.io <Icon name="arrow" />
        </a>
        <a href="#root">Back to top ↑</a>
      </footer>
    </>
  );
}

const numberFormat = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 1,
});

function Totals({ snapshot }: { snapshot: PingSnapshot | null }) {
  const format = (value?: number) =>
    value === undefined ? "—" : numberFormat.format(value);

  return (
    <dl className="totals" aria-label="Last 60 seconds">
      <div>
        <dt>Active requests</dt>
        <dd>
          {format(snapshot?.activeRequestsLast60s)}
          <small>Last 60 seconds</small>
        </dd>
      </div>
      <div>
        <dt>Unique clients</dt>
        <dd>
          {format(snapshot?.uniqueClientsLast60s)}
          <small>Last 60 seconds</small>
        </dd>
      </div>
      <div>
        <dt>Total tokens</dt>
        <dd>
          {format(snapshot?.totalTokens)}
          <small>Input + output</small>
        </dd>
      </div>
      <div>
        <dt>Tokens / min</dt>
        {/* One rolling minute includes all input and output tokens. */}
        <dd>
          {format(snapshot?.totalTokens)}
          <small>{format(snapshot?.tokensPerSecond)} / sec</small>
        </dd>
      </div>
    </dl>
  );
}

function Trend({
  title,
  points,
  metric,
}: {
  title: string;
  points: PingSnapshot[];
  metric: "activeRequestsLast60s" | "averageAvailability";
}) {
  const percent = metric === "averageAvailability";
  const end = points.at(-1)?.collectedAt ?? 0;
  const start = points[0]?.collectedAt ?? end;
  const values = points.map((point) =>
    percent && !point.activeModelCount ? null : point[metric],
  );
  const value = values.at(-1);
  const max = percent ? 1 : Math.max(1, ...values.map((v) => v ?? 0));
  const y = (n: number) => 46 - (40 * n) / max;
  // Draw gaps when observations are missing or the tab was backgrounded.
  const path = points
    .map((p, i) => {
      const v = values[i];
      if (v == null) return "";
      const x = 300 - (296 * (end - p.collectedAt)) / Math.max(1, end - start);
      const move =
        values[i - 1] == null ||
        p.collectedAt - points[i - 1].collectedAt > 5000;
      return (move ? "M" : "L") + x + " " + y(v);
    })
    .join(" ");
  const display =
    value == null
      ? "—"
      : percent
        ? (value * 100).toFixed(1) + "%"
        : value.toLocaleString();
  return (
    <section className="trend">
      <h3>{title}</h3>
      <strong>{display}</strong>
      <svg
        viewBox="0 0 304 52"
        preserveAspectRatio="none"
        role="img"
        aria-label={title + " trend, " + display}
      >
        <path
          d="M0 6H304 M0 26H304 M0 46H304"
          stroke="var(--line)"
          strokeDasharray="3 3"
        />
        <path
          d={path}
          stroke="currentColor"
          fill="none"
          strokeWidth="2"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        {value != null && (
          <circle cx="300" cy={y(value)} r="3" fill="currentColor" />
        )}
      </svg>
      <small>{points.length > 1 ? points[0].timeLabel : "Sampling…"}</small>
      <small>{points.at(-1)?.timeLabel}</small>
    </section>
  );
}
