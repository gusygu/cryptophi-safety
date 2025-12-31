import type {
  Vec3,
  VisChartEdge,
  VisChartFrame,
  VisChartNode,
  VisChartSymbol,
  VisChartStatsSnapshot,
} from "@/lib/labs/vischart/vischart.types";

export type {
  Vec3,
  VisChartEdge,
  VisChartFrame,
  VisChartNode,
  VisChartSymbol,
  VisChartStatsSnapshot,
};

/* ---------- Controller / State ---------- */

export type VisChartConfig = {
  autoRotate?: boolean;
  rotationSpeed?: number; // radians per second
  damping?: number; // 0..1
};

export type VisChartState = {
  rotation: { x: number; y: number; z: number };
  zoom: number;
  cycle: {
    frame: VisChartFrame;
    tickId: number;
    at: number;
  } | null;
};

export type VisChartController = {
  getState(): VisChartState;
  setFrame(frame: VisChartFrame): void;
  tick(dt: number): void;
  reset(): void;
  applyDrag(dx: number, dy: number): void;
  applyZoom(delta: number): void;
};

/* ---------- Model ---------- */

export type VisChartNodeTag = {
  symbol: VisChartSymbol;
  universeIndex: number; // index in coinUniverse array
  isPreview: boolean; // whether this node is in previewSymbols
};

export type VisChartNodeModel = {
  id: string; // stable id (symbol)
  tag: VisChartNodeTag;
  position: Vec3; // stable 3D position (layout)
  raw?: unknown; // optional raw payload later
};

export type VisChartEdgeTag = {
  from: VisChartSymbol;
  to: VisChartSymbol;
  isPreviewEdge: boolean; // always true after filtering
};

export type VisChartEdgeModel = {
  key: string;
  tag: VisChartEdgeTag;
  raw: {
    amp?: number;
    vSwap?: number;
  };
};

export type VisChartModel = {
  context: VisChartInflow["context"];
  nodes: VisChartNodeModel[];
  edges: VisChartEdgeModel[];
  snapshot: VisChartStatsSnapshot;
};

/* ---------- Cycle ---------- */

export type VisChartCycleConfig = {
  intervalMs: number;
  runImmediately?: boolean;
};

export type VisChartCycleEvent =
  | { type: "tick"; tickId: number; at: number }
  | { type: "start"; at: number }
  | { type: "stop"; at: number }
  | { type: "resync"; at: number; intervalMs: number };

export type VisChartCycle = {
  start(): void;
  stop(): void;
  isRunning(): boolean;
  setIntervalMs(intervalMs: number): void;
  onEvent(cb: (ev: VisChartCycleEvent) => void): () => void;
};

export type VisChartCycleRunnerState = {
  status: "idle" | "loading" | "ready" | "error";
  tickId: number;
  lastAt: number;
  error: unknown;
};

export type VisChartCycleRunner = {
  start(): void;
  stop(): void;
  isRunning(): boolean;
  triggerOnce(): void;
  getState(): VisChartCycleRunnerState;
};

/* ---------- Interaction ---------- */

export type VisChartRotation = {
  yaw: number; // around Y
  pitch: number; // around X
  roll: number; // around Z
};

export type VisChartInteractionConfig = {
  autoRotate?: boolean;
  autoRotateSpeed?: Vec3; // [yaw, pitch, roll]
  damping?: number;
  zoom?: {
    min?: number;
    max?: number;
    step?: number;
  };
  pitchLimits?: {
    min: number;
    max: number;
  };
};

export type VisChartInteractionState = {
  rotation: VisChartRotation;
  velocity: Vec3; // angular velocity
  zoom: number;
};

export type VisChartInteraction = {
  getState(): VisChartInteractionState;
  update(dt: number): void;
  applyDrag(dx: number, dy: number): void;
  applyZoom(delta: number): void;
  reset(): void;
};

/* ---------- Fetcher ---------- */

export type VisChartContext = {
  badge: string;
  timing: {
    autoRefreshMs: number;
  };
  poll: unknown;
  coinUniverse: VisChartSymbol[];
  previewSymbols: VisChartSymbol[];
};

export type VisChartInflow = {
  context: VisChartContext;
  snapshot: VisChartStatsSnapshot;
};

export type VisChartFramePayload = {
  frame: VisChartFrame;
  context: VisChartContext;
  model: VisChartModel;
};

/* ---------- Specifics ---------- */

export type VisChartNodeSpecifics = {
  kind: "node";
  symbol: VisChartSymbol;
  wallet?: {
    valueUsd?: number;
    balance?: number;
  };
  inflation?: {
    value?: number;
    tier?: "deflation" | "neutral" | "inflation";
    clusterId?: string;
  };
};

export type VisChartEdgeSpecifics = {
  kind: "edge";
  from: VisChartSymbol;
  to: VisChartSymbol;
  amp?: number;
  vSwap?: number;
  raw?: {
    from?: VisChartSymbol;
    to?: VisChartSymbol;
    amp?: number;
    vSwap?: number;
    meta?: Record<string, unknown>;
  };
};

export type VisChartSpecifics =
  | VisChartNodeSpecifics
  | VisChartEdgeSpecifics
  | null;
