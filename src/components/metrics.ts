import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MutableRefObject, ReactNode } from "react";
export type PingErrors = {
  total: number;
  "4xx": number;
  "5xx": number;
  timeouts: number;
};

export type PingTokens = {
  input: number;
  output: number;
};

export type PingResponseTime = {
  average_seconds: number;
  samples: number;
};

export type PingHealth = {
  attempts: number;
  error_rate: number;
  routing_healthy: boolean;
};

export type ModelMetrics = {
  success_200: number;
  errors: PingErrors;
  tokens: PingTokens;
  response_time: PingResponseTime;
  health: PingHealth;
};

export type PingResponse = {
  message: string;
  active_requests_last_60s: number;
  unique_clients_last_60s: number;
  unique_clients_last_60s_breakdown: {
    a: number;
    t: number;
    l: number;
    p: number;
  };
  model_metrics_last_60s: Record<string, ModelMetrics>;
};

export type ModelSnapshot = {
  model: string;
  shortModel: string;
  success200: number;
  errorsTotal: number;
  errors4xx: number;
  errors5xx: number;
  timeouts: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  totalRequests: number;
  successRate: number;
  errorRate: number;
  timeoutRate: number;
  averageResponseTimeSeconds: number;
  responseTimeSamples: number;
  attempts: number;
  availability: number;
  routingHealthy: boolean;
};

export type PingSnapshot = {
  id: number;
  collectedAt: number;
  timeLabel: string;
  activeRequestsLast60s: number;
  uniqueClientsLast60s: number;
  anonymousClientsLast60s: number;
  tokenClientsLast60s: number;
  priorityClientsLast60s: number;
  success200: number;
  errorsTotal: number;
  errors4xx: number;
  errors5xx: number;
  timeouts: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  totalRequests: number;
  successRate: number;
  errorRate: number;
  timeoutRate: number;
  averageResponseTimeSeconds: number;
  averageAvailability: number;
  activeModelCount: number;
  tokensPerSecond: number;
  modelCount: number;
  models: ModelSnapshot[];
};

export type UseRealtimePingMetricsOptions = {
  endpoint?: string;
  retry?: number;
  intervalMs?: number;
  renderIntervalMs?: number;
  maxPoints?: number;
  requestTimeoutMs?: number;
  pollWhenHidden?: boolean;
  fetchInit?: Omit<RequestInit, "method" | "body" | "signal">;
  onSample?: (sample: PingSnapshot, raw: PingResponse) => void;
  onError?: (error: Error) => void;
};

export type UseRealtimePingMetricsResult = {
  history: PingSnapshot[];
  latest: PingSnapshot | null;
  latestRaw: PingResponse | null;
  error: string | null;
  failuresInRow: number;
  isRunning: boolean;
  start: () => void;
  stop: () => void;
  clearHistory: () => void;
};

const DEFAULT_ENDPOINT = "https://api.llm7.io/ping";
const DEFAULT_INTERVAL_MS = 250;
const DEFAULT_RENDER_INTERVAL_MS = 1_000;
const DEFAULT_MAX_POINTS = 240;
const DEFAULT_REQUEST_TIMEOUT_MS = 6_000;
export function useRealtimePingMetrics({
  endpoint = DEFAULT_ENDPOINT,
  retry,
  intervalMs = DEFAULT_INTERVAL_MS,
  renderIntervalMs = DEFAULT_RENDER_INTERVAL_MS,
  maxPoints = DEFAULT_MAX_POINTS,
  requestTimeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
  pollWhenHidden = false,
  fetchInit,
  onSample,
  onError,
}: UseRealtimePingMetricsOptions = {}): UseRealtimePingMetricsResult {
  const [history, setHistory] = useState<PingSnapshot[]>([]);
  const [latestRaw, setLatestRaw] = useState<PingResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failuresInRow, setFailuresInRow] = useState(0);
  const [isRunning, setIsRunning] = useState(true);

  const timerRef = useRef<number | null>(null);
  const flushTimerRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const sequenceRef = useRef(0);
  const historyRef = useRef<PingSnapshot[]>([]);
  const latestRawRef = useRef<PingResponse | null>(null);
  const errorRef = useRef<string | null>(null);
  const failuresInRowRef = useRef(0);
  const onSampleRef = useLatestRef(onSample);
  const onErrorRef = useLatestRef(onError);

  const safeIntervalMs = Math.max(100, Math.floor(intervalMs));
  const safeRenderIntervalMs = Math.max(250, Math.floor(renderIntervalMs));
  const safeMaxPoints = Math.max(1, Math.floor(maxPoints));
  const safeRequestTimeoutMs = Math.max(500, Math.floor(requestTimeoutMs));

  const flushState = useCallback(() => {
    setHistory(historyRef.current);
    setLatestRaw(latestRawRef.current);
    setError(errorRef.current);
    setFailuresInRow(failuresInRowRef.current);
  }, []);

  const start = useCallback(() => {
    setIsRunning(true);
  }, []);

  const stop = useCallback(() => {
    setIsRunning(false);
  }, []);

  const clearHistory = useCallback(() => {
    historyRef.current = [];
    flushState();
  }, [flushState]);

  useEffect(() => {
    if (!isRunning) {
      clearTimer(timerRef);
      abortRef.current?.abort();
      return;
    }

    let disposed = false;

    const scheduleNextPoll = (delayMs: number) => {
      clearTimer(timerRef);
      timerRef.current = window.setTimeout(() => {
        void poll();
      }, delayMs);
    };

    const poll = async () => {
      if (disposed) {
        return;
      }

      if (
        !pollWhenHidden &&
        typeof document !== "undefined" &&
        document.visibilityState === "hidden"
      ) {
        scheduleNextPoll(safeIntervalMs);
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;

      const timeoutId = window.setTimeout(() => {
        controller.abort();
      }, safeRequestTimeoutMs);

      try {
        const response = await fetch(endpoint, {
          cache: "no-store",
          ...fetchInit,
          method: "GET",
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error(`Ping endpoint returned HTTP ${response.status}`);
        }

        const payload = normalisePingResponse(await response.json());
        if (disposed) return;
        const snapshot = createPingSnapshot(payload, sequenceRef.current++);

        const recovering = errorRef.current !== null;
        latestRawRef.current = payload;
        errorRef.current = null;
        failuresInRowRef.current = 0;
        const nextHistory = [
          ...historyRef.current.filter(
            (point) => snapshot.collectedAt - point.collectedAt <= 60000,
          ),
          snapshot,
        ];
        historyRef.current =
          nextHistory.length > safeMaxPoints
            ? nextHistory.slice(nextHistory.length - safeMaxPoints)
            : nextHistory;

        if (nextHistory.length === 1 || recovering) flushState();
        onSampleRef.current?.(snapshot, payload);
      } catch (caughtError) {
        if (!disposed) {
          const nextError = controller.signal.aborted
            ? new Error(
                `Ping request timed out after ${safeRequestTimeoutMs} ms`,
              )
            : toError(caughtError);

          errorRef.current = nextError.message;
          failuresInRowRef.current += 1;
          flushState();
          onErrorRef.current?.(nextError);
        }
      } finally {
        window.clearTimeout(timeoutId);

        if (abortRef.current === controller) {
          abortRef.current = null;
        }

        if (!disposed) {
          scheduleNextPoll(safeIntervalMs);
        }
      }
    };

    void poll();

    return () => {
      disposed = true;
      clearTimer(timerRef);
      abortRef.current?.abort();
    };
  }, [
    endpoint,
    retry,
    flushState,
    fetchInit,
    isRunning,
    pollWhenHidden,
    safeIntervalMs,
    safeMaxPoints,
    safeRequestTimeoutMs,
    onSampleRef,
    onErrorRef,
  ]);

  useEffect(() => {
    flushState();

    if (!isRunning) {
      clearTimer(flushTimerRef);
      return;
    }

    flushTimerRef.current = window.setInterval(() => {
      flushState();
    }, safeRenderIntervalMs);

    return () => {
      clearTimer(flushTimerRef);
    };
  }, [flushState, isRunning, safeRenderIntervalMs]);

  const latest = history.length > 0 ? history[history.length - 1] : null;

  return {
    history,
    latest,
    latestRaw,
    error,
    failuresInRow,
    isRunning,
    start,
    stop,
    clearHistory,
  };
}

function createPingSnapshot(raw: PingResponse, id: number): PingSnapshot {
  const models = Object.entries(raw.model_metrics_last_60s)
    .map(([model, metrics]) => createModelSnapshot(model, metrics))
    .sort(
      (left, right) =>
        right.totalRequests - left.totalRequests ||
        right.totalTokens - left.totalTokens ||
        left.model.localeCompare(right.model),
    );

  const aggregate = models.reduce(
    (accumulator, model) => ({
      success200: accumulator.success200 + model.success200,
      errorsTotal: accumulator.errorsTotal + model.errorsTotal,
      errors4xx: accumulator.errors4xx + model.errors4xx,
      errors5xx: accumulator.errors5xx + model.errors5xx,
      timeouts: accumulator.timeouts + model.timeouts,
      inputTokens: accumulator.inputTokens + model.inputTokens,
      outputTokens: accumulator.outputTokens + model.outputTokens,
      totalTokens: accumulator.totalTokens + model.totalTokens,
      totalRequests: accumulator.totalRequests + model.totalRequests,
      activeModelCount:
        accumulator.activeModelCount + (model.attempts > 0 ? 1 : 0),
      availabilityTotal:
        accumulator.availabilityTotal +
        (model.attempts > 0 ? model.availability : 0),
      responseTimeTotal:
        accumulator.responseTimeTotal +
        (model.responseTimeSamples > 0 ? model.averageResponseTimeSeconds : 0),
      responseTimeModelCount:
        accumulator.responseTimeModelCount +
        (model.responseTimeSamples > 0 ? 1 : 0),
    }),
    {
      success200: 0,
      errorsTotal: 0,
      errors4xx: 0,
      errors5xx: 0,
      timeouts: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      totalRequests: 0,
      activeModelCount: 0,
      availabilityTotal: 0,
      responseTimeTotal: 0,
      responseTimeModelCount: 0,
    },
  );

  const collectedAt = Date.now();

  return {
    id,
    collectedAt,
    timeLabel: formatTimeLabel(collectedAt),
    activeRequestsLast60s: raw.active_requests_last_60s,
    uniqueClientsLast60s: raw.unique_clients_last_60s,
    anonymousClientsLast60s: raw.unique_clients_last_60s_breakdown.a,
    tokenClientsLast60s: raw.unique_clients_last_60s_breakdown.t,
    priorityClientsLast60s:
      raw.unique_clients_last_60s_breakdown.l +
      raw.unique_clients_last_60s_breakdown.p,
    success200: aggregate.success200,
    errorsTotal: aggregate.errorsTotal,
    errors4xx: aggregate.errors4xx,
    errors5xx: aggregate.errors5xx,
    timeouts: aggregate.timeouts,
    inputTokens: aggregate.inputTokens,
    outputTokens: aggregate.outputTokens,
    totalTokens: aggregate.totalTokens,
    totalRequests: aggregate.totalRequests,
    successRate: ratio(aggregate.success200, aggregate.totalRequests),
    errorRate: ratio(aggregate.errorsTotal, aggregate.totalRequests),
    timeoutRate: ratio(aggregate.timeouts, aggregate.totalRequests),
    averageResponseTimeSeconds:
      aggregate.responseTimeModelCount > 0
        ? aggregate.responseTimeTotal / aggregate.responseTimeModelCount
        : 0,
    averageAvailability:
      aggregate.activeModelCount > 0
        ? aggregate.availabilityTotal / aggregate.activeModelCount
        : 0,
    activeModelCount: aggregate.activeModelCount,
    tokensPerSecond: aggregate.totalTokens / 60,
    modelCount: models.length,
    models,
  };
}

function createModelSnapshot(
  model: string,
  metrics: ModelMetrics,
): ModelSnapshot {
  const success200 = metrics.success_200;
  const errorsTotal = metrics.errors.total;
  const attempts = metrics.health.attempts;
  const totalRequests = success200 + errorsTotal;
  const inputTokens = metrics.tokens.input;
  const outputTokens = metrics.tokens.output;

  return {
    model,
    shortModel: shortenModelName(model),
    success200,
    errorsTotal,
    errors4xx: metrics.errors["4xx"],
    errors5xx: metrics.errors["5xx"],
    timeouts: metrics.errors.timeouts,
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    totalRequests,
    successRate: ratio(success200, totalRequests),
    errorRate: ratio(errorsTotal, totalRequests),
    timeoutRate: ratio(metrics.errors.timeouts, totalRequests),
    averageResponseTimeSeconds: metrics.response_time.average_seconds,
    responseTimeSamples: metrics.response_time.samples,
    attempts,
    availability: 1 - clampRatio(metrics.health.error_rate),
    routingHealthy: metrics.health.routing_healthy,
  };
}

export function normalisePingResponse(payload: unknown): PingResponse {
  if (!isRecord(payload)) {
    throw new Error("Ping response is not a JSON object");
  }

  const clientBreakdown = normaliseClientBreakdown(
    payload.unique_clients_last_60s_breakdown,
  );
  const uniqueClientsLast60s =
    typeof payload.unique_clients_last_60s === "number" &&
    Number.isFinite(payload.unique_clients_last_60s)
      ? payload.unique_clients_last_60s
      : Object.values(clientBreakdown).reduce((sum, count) => sum + count, 0);
  const rawModelMetrics = payload.model_metrics_last_60s;
  if (!isRecord(rawModelMetrics)) throw new Error("Missing model metrics");

  const modelMetrics: Record<string, ModelMetrics> = {};

  for (const [modelName, value] of Object.entries(rawModelMetrics)) {
    if (modelName.trim().length > 0) {
      modelMetrics[modelName] = normaliseModelMetrics(value);
    }
  }

  return {
    message: typeof payload.message === "string" ? payload.message : "",
    active_requests_last_60s: readFiniteNumber(
      payload.active_requests_last_60s,
    ),
    unique_clients_last_60s: uniqueClientsLast60s,
    unique_clients_last_60s_breakdown: clientBreakdown,
    model_metrics_last_60s: modelMetrics,
  };
}

function normaliseClientBreakdown(
  value: unknown,
): PingResponse["unique_clients_last_60s_breakdown"] {
  const record = isRecord(value) ? value : {};

  return {
    a: readFiniteNumber(record.a),
    t: readFiniteNumber(record.t),
    l: readFiniteNumber(record.l),
    p: readFiniteNumber(record.p),
  };
}

function normaliseModelMetrics(value: unknown): ModelMetrics {
  const record = isRecord(value) ? value : {};
  const errors = isRecord(record.errors) ? record.errors : {};
  const tokens = isRecord(record.tokens) ? record.tokens : {};
  const responseTime = isRecord(record.response_time)
    ? record.response_time
    : {};
  const health = isRecord(record.health) ? record.health : {};

  return {
    success_200: readFiniteNumber(record.success_200),
    errors: {
      total: readFiniteNumber(errors.total),
      "4xx": readFiniteNumber(errors["4xx"]),
      "5xx": readFiniteNumber(errors["5xx"]),
      timeouts: readFiniteNumber(errors.timeouts),
    },
    tokens: {
      input: readFiniteNumber(tokens.input),
      output: readFiniteNumber(tokens.output),
    },
    response_time: {
      average_seconds: readFiniteNumber(responseTime.average_seconds),
      samples: readFiniteNumber(responseTime.samples),
    },
    health: {
      attempts: readFiniteNumber(
        health.attempts ??
          readFiniteNumber(record.success_200) + readFiniteNumber(errors.total),
      ),
      error_rate: clampRatio(readFiniteNumber(health.error_rate)),
      routing_healthy:
        typeof health.routing_healthy === "boolean"
          ? health.routing_healthy
          : true,
    },
  };
}

function useLatestRef<T>(value: T) {
  const ref = useRef(value);

  useEffect(() => {
    ref.current = value;
  }, [value]);

  return ref;
}

function clearTimer(timerRef: MutableRefObject<number | null>) {
  if (timerRef.current !== null) {
    window.clearTimeout(timerRef.current);
    timerRef.current = null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readFiniteNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function ratio(numerator: number, denominator: number): number {
  return denominator > 0 ? numerator / denominator : 0;
}

function clampRatio(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function toError(value: unknown): Error {
  if (value instanceof Error) {
    return value;
  }

  return new Error(typeof value === "string" ? value : "Unknown ping error");
}

function shortenModelName(model: string): string {
  return model.length > 14 ? `${model.slice(0, 12)}..` : model;
}

function formatTimeLabel(timestamp: number): string {
  const date = new Date(timestamp);
  const hhmmss = date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });

  return hhmmss;
}
