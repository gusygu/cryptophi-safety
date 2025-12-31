import type { SamplingMark, SamplingWindowKey } from "@/core/features/str-aux/sampling";
import type { SamplingStore } from "@/core/features/str-aux/sampling/store";

export type StrAuxGatingState = "not_ready" | "ready";
export type StrAuxGatingReason =
  | "INSUFFICIENT_POINTS"
  | "INCOMPLETE_MARKER"
  | "INSUFFICIENT_WINDOW"
  | "GAPS_DETECTED"
  | "OK";

export type StrAuxGatingDecision = {
  state: StrAuxGatingState;
  reason: StrAuxGatingReason;
  counts: { points: number; markers: number; windowMarkers: number };
  coverage: { windowMinutes: number; expectedMinutes: number };
  thresholds: {
    pointsPerMarker: number;
    markerSeconds: number;
    pointSeconds: number;
    windowMinutes: number;
    requiredMarkers: number;
  };
  gaps: { count: number; maxGapSeconds: number };
};

export const STR_AUX_SAMPLING_CONSTANTS = {
  pointSeconds: 10,
  markerSeconds: 80,
  windowMinutes: 40,
} as const;

export function requiredMarkers(windowMinutes = STR_AUX_SAMPLING_CONSTANTS.windowMinutes) {
  return Math.ceil((windowMinutes * 60) / STR_AUX_SAMPLING_CONSTANTS.markerSeconds);
}

function countFullMarkers(marks: SamplingMark[], pointsPerMarker: number) {
  return marks.filter((mark) => mark.pointsCount >= pointsPerMarker && mark.health.status !== "error").length;
}

function calcCoverageMinutes(marks: SamplingMark[]) {
  if (!marks.length) return 0;
  const first = marks[0];
  const last = marks[marks.length - 1];
  const spanMs = Math.max(0, (last?.closedAt ?? 0) - (first?.startedAt ?? 0));
  return spanMs / 60_000;
}

function calcGapStats(marks: SamplingMark[], markerSeconds: number) {
  if (marks.length < 2) return { count: 0, maxGapSeconds: 0 };
  const maxAllowedGapMs = markerSeconds * 1_000 * 1.5;
  let gapCount = 0;
  let maxGapMs = 0;
  for (let i = 1; i < marks.length; i += 1) {
    const gapMs = (marks[i]?.startedAt ?? 0) - (marks[i - 1]?.closedAt ?? 0);
    if (gapMs > maxAllowedGapMs) {
      gapCount += 1;
      if (gapMs > maxGapMs) maxGapMs = gapMs;
    }
  }
  return { count: gapCount, maxGapSeconds: maxGapMs / 1_000 };
}

export function evaluateStrAuxGating(params: {
  sampler: SamplingStore;
  symbol: string;
  window: SamplingWindowKey;
}): StrAuxGatingDecision {
  const { sampler, symbol, window } = params;
  const points = sampler.getPoints(symbol, window);
  const marks = sampler.getMarks(symbol, window);

  const pointsCount = points.length;
  const markersCount = marks.length;
  const pointsPerMarker = Math.max(1, Math.round(STR_AUX_SAMPLING_CONSTANTS.markerSeconds / STR_AUX_SAMPLING_CONSTANTS.pointSeconds));
  const windowMinutes = calcCoverageMinutes(marks);
  const expectedMinutes = STR_AUX_SAMPLING_CONSTANTS.windowMinutes;
  const targetMarkers = requiredMarkers(expectedMinutes);
  const fullMarkers = countFullMarkers(marks, pointsPerMarker);
  const gaps = calcGapStats(marks, STR_AUX_SAMPLING_CONSTANTS.markerSeconds);
  const latestMark = marks[marks.length - 1] ?? null;
  const markerReady =
    Boolean(latestMark) &&
    latestMark.pointsCount >= pointsPerMarker &&
    latestMark.health.status !== "error";

  let state: StrAuxGatingState = "ready";
  let reason: StrAuxGatingReason = "OK";

  if (pointsCount < 1) {
    state = "not_ready";
    reason = "INSUFFICIENT_POINTS";
  } else if (!markerReady) {
    state = "not_ready";
    reason = "INCOMPLETE_MARKER";
  } else if (fullMarkers < targetMarkers) {
    state = "not_ready";
    reason = "INSUFFICIENT_WINDOW";
  } else if (gaps.count > 0) {
    state = "not_ready";
    reason = "GAPS_DETECTED";
  } else if (windowMinutes < expectedMinutes) {
    state = "not_ready";
    reason = "INSUFFICIENT_WINDOW";
  }

  return {
    state,
    reason,
    counts: {
      points: pointsCount,
      markers: markersCount,
      windowMarkers: fullMarkers,
    },
    coverage: {
      windowMinutes,
      expectedMinutes,
    },
    thresholds: {
      pointsPerMarker,
      markerSeconds: STR_AUX_SAMPLING_CONSTANTS.markerSeconds,
      pointSeconds: STR_AUX_SAMPLING_CONSTANTS.pointSeconds,
      windowMinutes: STR_AUX_SAMPLING_CONSTANTS.windowMinutes,
      requiredMarkers: targetMarkers,
    },
    gaps,
  };
}

export function summarizeGatingDecisions(decisions: StrAuxGatingDecision[]) {
  if (!decisions.length) {
    const empty = evaluateEmptyGating();
    return empty;
  }
  const anyReady = decisions.some((d) => d.state === "ready");
  if (anyReady) {
    const ready = decisions.find((d) => d.state === "ready") ?? decisions[0]!;
    return { ...ready };
  }

  const priority: StrAuxGatingReason[] = [
    "INSUFFICIENT_POINTS",
    "INCOMPLETE_MARKER",
    "GAPS_DETECTED",
    "INSUFFICIENT_WINDOW",
  ];
  const pick = decisions
    .slice()
    .sort((a, b) => priority.indexOf(a.reason) - priority.indexOf(b.reason))[0]!;
  return { ...pick };
}

export function readyGatingDecision(): StrAuxGatingDecision {
  return {
    state: "ready",
    reason: "OK",
    counts: { points: 0, markers: 0, windowMarkers: 0 },
    coverage: { windowMinutes: STR_AUX_SAMPLING_CONSTANTS.windowMinutes, expectedMinutes: STR_AUX_SAMPLING_CONSTANTS.windowMinutes },
    thresholds: {
      pointsPerMarker: Math.round(
        STR_AUX_SAMPLING_CONSTANTS.markerSeconds / STR_AUX_SAMPLING_CONSTANTS.pointSeconds,
      ),
      markerSeconds: STR_AUX_SAMPLING_CONSTANTS.markerSeconds,
      pointSeconds: STR_AUX_SAMPLING_CONSTANTS.pointSeconds,
      windowMinutes: STR_AUX_SAMPLING_CONSTANTS.windowMinutes,
      requiredMarkers: requiredMarkers(),
    },
    gaps: { count: 0, maxGapSeconds: 0 },
  };
}

function evaluateEmptyGating(): StrAuxGatingDecision {
  return {
    state: "not_ready",
    reason: "INSUFFICIENT_POINTS",
    counts: { points: 0, markers: 0, windowMarkers: 0 },
    coverage: { windowMinutes: 0, expectedMinutes: STR_AUX_SAMPLING_CONSTANTS.windowMinutes },
    thresholds: {
      pointsPerMarker: Math.round(
        STR_AUX_SAMPLING_CONSTANTS.markerSeconds / STR_AUX_SAMPLING_CONSTANTS.pointSeconds,
      ),
      markerSeconds: STR_AUX_SAMPLING_CONSTANTS.markerSeconds,
      pointSeconds: STR_AUX_SAMPLING_CONSTANTS.pointSeconds,
      windowMinutes: STR_AUX_SAMPLING_CONSTANTS.windowMinutes,
      requiredMarkers: requiredMarkers(),
    },
    gaps: { count: 0, maxGapSeconds: 0 },
  };
}
