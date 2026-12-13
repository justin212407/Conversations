import { ValueType, type HrTime } from "@opentelemetry/api"
import { JsonMetricsSerializer } from "@opentelemetry/otlp-transformer"
import type { Resource } from "@opentelemetry/resources"
import {
  AggregationTemporality,
  DataPointType,
  type GaugeMetricData,
  type HistogramMetricData,
  type MetricData,
  type ResourceMetrics,
  type SumMetricData,
} from "@opentelemetry/sdk-metrics"
import type { Counter, Gauge, Histogram } from "@prometheus-io/client"
import type { ServiceName } from "@conversations/shared"

export const MAX_METRICS_BYTES = 256 * 1024
export const MAX_METRICS_DATA_POINTS = 2000

const statusClasses = new Set(["1xx", "2xx", "3xx", "4xx", "5xx", "other"])
const outcomes = new Set(["success", "failed", "ignored"])

export interface OwnedMetricsAllowlist {
  readonly service: ServiceName
  readonly stages: ReadonlySet<string>
  readonly failures: ReadonlySet<string>
  readonly routes: ReadonlySet<string>
  readonly methods: ReadonlySet<string>
  readonly operationDurationBuckets: readonly number[]
  readonly httpDurationBuckets: readonly number[]
}

export interface OwnedMetricsInstruments {
  readonly operations: Counter<"stage" | "outcome" | "failure_code">
  readonly duration: Histogram<"stage" | "outcome">
  readonly httpRequests: Counter<"route" | "method" | "status_class">
  readonly httpDuration: Histogram<"route" | "method" | "status_class">
  readonly sockets: Gauge<never>
}

function compareHrTime(a: HrTime, b: HrTime): number {
  return a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]
}

function maxHrTime(a: HrTime, b: HrTime): HrTime {
  return compareHrTime(a, b) >= 0 ? a : b
}

function nowHrTime(after?: HrTime): HrTime {
  const ms = Date.now()
  const current: HrTime = [Math.floor(ms / 1000), (ms % 1000) * 1_000_000]
  return after ? maxHrTime(current, after) : current
}

function nextHrTime(after: HrTime): HrTime {
  const current = nowHrTime()
  if (compareHrTime(current, after) > 0) return current
  const nano = after[1] + 1
  return nano >= 1_000_000_000 ? [after[0] + 1, 0] : [after[0], nano]
}

function seriesKey(name: string, labels: Record<string, string>): string {
  return (
    name +
    "\0" +
    Object.keys(labels)
      .sort()
      .map((k) => k + "=" + labels[k])
      .join("\0")
  )
}

function validLabelString(
  value: unknown,
  allowed: ReadonlySet<string>
): string | undefined {
  return typeof value === "string" && allowed.has(value) ? value : undefined
}

export class ClosedMetricsProjector {
  private readonly processStart: HrTime
  private lastSampleTime: HrTime
  private readonly seriesState = new Map<
    string,
    {
      startTime: HrTime
      lastValue: number
      lastSum?: number
      lastBuckets?: number[]
    }
  >()

  constructor(
    private readonly resource: Resource,
    private readonly allowlist: OwnedMetricsAllowlist,
    private readonly instruments: OwnedMetricsInstruments
  ) {
    this.processStart = nowHrTime()
    this.lastSampleTime = this.processStart
  }

  private resolveSeriesStart(
    key: string,
    cumulativeValue: number,
    sampleTime: HrTime,
    histogram?: { sum: number; buckets: number[] }
  ): HrTime {
    const existing = this.seriesState.get(key)
    if (!existing) {
      this.seriesState.set(key, {
        startTime: this.processStart,
        lastValue: cumulativeValue,
        ...(histogram
          ? { lastSum: histogram.sum, lastBuckets: [...histogram.buckets] }
          : {}),
      })
      return this.processStart
    }
    const reset =
      cumulativeValue < existing.lastValue ||
      (histogram !== undefined &&
        (histogram.sum < (existing.lastSum ?? 0) ||
          histogram.buckets.some(
            (count, index) => count < (existing.lastBuckets?.[index] ?? 0)
          )))
    if (reset) {
      const resetTime = nextHrTime(
        maxHrTime(
          maxHrTime(existing.startTime, sampleTime),
          this.lastSampleTime
        )
      )
      this.lastSampleTime = maxHrTime(this.lastSampleTime, resetTime)
      this.seriesState.set(key, {
        startTime: resetTime,
        lastValue: cumulativeValue,
        ...(histogram
          ? { lastSum: histogram.sum, lastBuckets: [...histogram.buckets] }
          : {}),
      })
      return resetTime
    }
    existing.lastValue = cumulativeValue
    if (histogram) {
      existing.lastSum = histogram.sum
      existing.lastBuckets = [...histogram.buckets]
    }
    return existing.startTime
  }

  private async projectCounter(
    instrument: Counter<string>,
    name: string,
    description: string,
    extractLabels: (
      raw: Record<string, unknown>
    ) => Record<string, string> | undefined,
    sampleTime: HrTime
  ): Promise<SumMetricData | undefined> {
    const raw = await instrument.get()
    const dataPoints: SumMetricData["dataPoints"] = []
    for (const entry of raw.values) {
      if (typeof entry.value !== "number" || !Number.isFinite(entry.value))
        continue
      const labels = extractLabels(entry.labels as Record<string, unknown>)
      if (!labels) continue
      const startTime = this.resolveSeriesStart(
        seriesKey(name, labels),
        entry.value,
        sampleTime
      )
      dataPoints.push({
        attributes: labels,
        startTime,
        endTime: maxHrTime(sampleTime, startTime),
        value: entry.value,
      })
    }
    if (dataPoints.length === 0) return undefined
    return {
      descriptor: {
        name,
        description,
        unit: "",
        valueType: ValueType.DOUBLE,
      },
      aggregationTemporality: AggregationTemporality.CUMULATIVE,
      dataPointType: DataPointType.SUM,
      isMonotonic: true,
      dataPoints,
    }
  }

  private async projectHistogram(
    instrument: Histogram<string>,
    name: string,
    description: string,
    explicitBounds: readonly number[],
    extractLabels: (
      raw: Record<string, unknown>
    ) => Record<string, string> | undefined,
    sampleTime: HrTime
  ): Promise<HistogramMetricData | undefined> {
    const raw = await instrument.get()
    type BucketGroup = {
      labels: Record<string, string>
      cumulativeBuckets: Map<number, number>
      count: number | undefined
      sum: number | undefined
    }
    const groups = new Map<string, BucketGroup>()
    for (const entry of raw.values) {
      const rawLabels = entry.labels as Record<string, unknown>
      const labels = extractLabels(rawLabels)
      if (!labels) continue
      const key = seriesKey(name, labels)
      let group = groups.get(key)
      if (!group) {
        group = {
          labels,
          cumulativeBuckets: new Map(),
          count: undefined,
          sum: undefined,
        }
        groups.set(key, group)
      }
      if (entry.metricName === name + "_bucket") {
        const le = rawLabels.le
        if (
          typeof le === "number" &&
          Number.isFinite(le) &&
          typeof entry.value === "number" &&
          Number.isFinite(entry.value)
        )
          group.cumulativeBuckets.set(le, entry.value)
      } else if (entry.metricName === name + "_sum") {
        group.sum = entry.value
      } else if (entry.metricName === name + "_count") {
        group.count = entry.value
      }
    }

    const dataPoints: HistogramMetricData["dataPoints"] = []
    for (const [key, group] of groups) {
      if (
        group.count === undefined ||
        group.sum === undefined ||
        !Number.isFinite(group.count) ||
        !Number.isFinite(group.sum)
      )
        continue
      // Convert Prometheus cumulative `le` buckets to OTLP per-bucket counts.
      const bucketCounts: number[] = []
      let previousCumulative = 0
      let valid = true
      for (const bound of explicitBounds) {
        const cumulative = group.cumulativeBuckets.get(bound)
        if (cumulative === undefined || cumulative < previousCumulative) {
          valid = false
          break
        }
        bucketCounts.push(cumulative - previousCumulative)
        previousCumulative = cumulative
      }
      if (!valid || group.count < previousCumulative) continue
      bucketCounts.push(group.count - previousCumulative)
      const startTime = this.resolveSeriesStart(key, group.count, sampleTime, {
        sum: group.sum,
        buckets: bucketCounts,
      })
      dataPoints.push({
        attributes: group.labels,
        startTime,
        endTime: maxHrTime(sampleTime, startTime),
        value: {
          buckets: {
            boundaries: [...explicitBounds],
            counts: bucketCounts,
          },
          count: group.count,
          sum: group.sum,
        },
      })
    }
    if (dataPoints.length === 0) return undefined
    return {
      descriptor: {
        name,
        description,
        unit: "s",
        valueType: ValueType.DOUBLE,
      },
      aggregationTemporality: AggregationTemporality.CUMULATIVE,
      dataPointType: DataPointType.HISTOGRAM,
      dataPoints,
    }
  }

  private async projectActiveConnections(
    sampleTime: HrTime
  ): Promise<GaugeMetricData | undefined> {
    const raw = await this.instruments.sockets.get()
    const entry = raw.values[0]
    if (
      !entry ||
      typeof entry.value !== "number" ||
      !Number.isFinite(entry.value)
    )
      return undefined
    return {
      descriptor: {
        name: "conversations_active_connections",
        description: "Currently admitted WebSocket connections",
        unit: "",
        valueType: ValueType.DOUBLE,
      },
      aggregationTemporality: AggregationTemporality.CUMULATIVE,
      dataPointType: DataPointType.GAUGE,
      dataPoints: [
        {
          attributes: { service: this.allowlist.service },
          startTime: this.processStart,
          endTime: sampleTime,
          value: entry.value,
        },
      ],
    }
  }

  async collectPayload(
    maxBytes = MAX_METRICS_BYTES,
    maxDataPoints = MAX_METRICS_DATA_POINTS
  ): Promise<Uint8Array | undefined> {
    const sampleTime = nowHrTime(this.lastSampleTime)
    this.lastSampleTime = sampleTime
    const { service, stages, failures, routes, methods } = this.allowlist
    const operationsLabels = (raw: Record<string, unknown>) => {
      const stage = validLabelString(raw.stage, stages)
      const outcome = validLabelString(raw.outcome, outcomes)
      const failure_code = validLabelString(raw.failure_code, failures)
      if (!stage || !outcome || !failure_code) return undefined
      return { service, stage, outcome, failure_code }
    }
    const durationLabels = (raw: Record<string, unknown>) => {
      const stage = validLabelString(raw.stage, stages)
      const outcome = validLabelString(raw.outcome, outcomes)
      if (!stage || !outcome) return undefined
      return { service, stage, outcome }
    }
    const httpLabels = (raw: Record<string, unknown>) => {
      const route = validLabelString(raw.route, routes)
      const method = validLabelString(raw.method, methods)
      const status_class = validLabelString(raw.status_class, statusClasses)
      if (!route || !method || !status_class) return undefined
      return { service, route, method, status_class }
    }

    const candidates = await Promise.all([
      this.projectCounter(
        this.instruments.operations,
        "conversations_operations_total",
        "Bounded service stage outcomes",
        operationsLabels,
        sampleTime
      ),
      this.projectHistogram(
        this.instruments.duration,
        "conversations_operation_duration_seconds",
        "Service stage duration",
        this.allowlist.operationDurationBuckets,
        durationLabels,
        sampleTime
      ),
      this.projectCounter(
        this.instruments.httpRequests,
        "conversations_http_requests_total",
        "HTTP requests by normalized route",
        httpLabels,
        sampleTime
      ),
      this.projectHistogram(
        this.instruments.httpDuration,
        "conversations_http_request_duration_seconds",
        "HTTP request duration",
        this.allowlist.httpDurationBuckets,
        httpLabels,
        sampleTime
      ),
      this.projectActiveConnections(sampleTime),
    ])

    const metrics: MetricData[] = candidates.filter(
      (m): m is Exclude<typeof m, undefined> => m !== undefined
    )
    let totalPoints = 0
    for (const metric of metrics) totalPoints += metric.dataPoints.length
    if (totalPoints === 0 || totalPoints > maxDataPoints) return undefined

    const resourceMetrics: ResourceMetrics = {
      resource: this.resource,
      scopeMetrics: [
        {
          scope: { name: "conversations-services", version: "1" },
          metrics,
        },
      ],
    }
    const serialized = JsonMetricsSerializer.serializeRequest(resourceMetrics)
    if (!serialized || serialized.byteLength > maxBytes) return undefined
    return serialized
  }
}

export class PeriodicMetricsExporter {
  private timer: NodeJS.Timeout | undefined
  private inFlight: Promise<void> | undefined
  private pending: Uint8Array | undefined
  private closed = false
  private closing: Promise<void> | undefined

  constructor(
    private readonly projector: ClosedMetricsProjector,
    private readonly send: (payload: Uint8Array) => Promise<boolean>,
    intervalMs: number,
    private readonly limits: { maxBytes?: number; maxDataPoints?: number } = {}
  ) {
    this.timer = setInterval(() => {
      void this.trigger()
    }, intervalMs)
  }

  private async collect(): Promise<Uint8Array | undefined> {
    try {
      return await this.projector.collectPayload(
        this.limits.maxBytes,
        this.limits.maxDataPoints
      )
    } catch {
      return undefined
    }
  }

  private dispatch(payload: Uint8Array): void {
    const run = Promise.resolve()
      .then(() => this.send(payload))
      .catch(() => false)
      .then(() => {
        const next = this.closed ? undefined : this.pending
        this.pending = undefined
        this.inFlight = undefined
        if (next) this.dispatch(next)
      })
    this.inFlight = run
  }

  async trigger(): Promise<void> {
    if (this.closed) return
    const payload = await this.collect()
    if (!payload || this.closed) return
    if (this.inFlight) {
      // Single replaceable pending snapshot bounds memory and skips stale snapshots.
      this.pending = payload
      return
    }
    this.dispatch(payload)
  }

  stopTimer(): void {
    if (this.timer !== undefined) {
      clearInterval(this.timer)
      this.timer = undefined
    }
  }

  shutdown(options: { flush?: boolean } = {}): Promise<void> {
    const flush = options.flush ?? true
    return (this.closing ??= (async () => {
      this.stopTimer()
      this.closed = true
      this.pending = undefined
      if (this.inFlight) {
        await this.inFlight
        return
      }
      if (!flush) return
      const finalPayload = await this.collect()
      if (!finalPayload) return
      try {
        await this.send(finalPayload)
      } catch {
        /* diagnostic export failure is isolated */
      }
    })())
  }
}
