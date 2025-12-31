import type {
  VisChartInteraction,
  VisChartInteractionConfig,
  VisChartInteractionState,
} from "./vischart.types";

type ResolvedInteractionConfig = {
  autoRotate: boolean;
  autoRotateSpeed: [number, number, number];
  damping: number;
  zoom: {
    min: number;
    max: number;
    step: number;
  };
  pitchLimits: {
    min: number;
    max: number;
  };
};

const DEFAULT_CONFIG: ResolvedInteractionConfig = {
  autoRotate: true,
  autoRotateSpeed: [0.12, 0.08, 0], // gentle drift
  damping: 0.92,
  zoom: {
    min: 0.75,
    max: 1.6,
    step: 0.08,
  },
  pitchLimits: {
    min: -Math.PI / 2 + 0.15,
    max: Math.PI / 2 - 0.15,
  },
};

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

export function createVisChartInteraction(
  config?: VisChartInteractionConfig
): VisChartInteraction {
  const autoRotateSpeed: ResolvedInteractionConfig["autoRotateSpeed"] =
    config?.autoRotateSpeed ?? DEFAULT_CONFIG.autoRotateSpeed;

  const zoom: ResolvedInteractionConfig["zoom"] = {
    min: config?.zoom?.min ?? DEFAULT_CONFIG.zoom.min,
    max: config?.zoom?.max ?? DEFAULT_CONFIG.zoom.max,
    step: config?.zoom?.step ?? DEFAULT_CONFIG.zoom.step,
  };

  const pitchLimits: ResolvedInteractionConfig["pitchLimits"] = {
    min: config?.pitchLimits?.min ?? DEFAULT_CONFIG.pitchLimits.min,
    max: config?.pitchLimits?.max ?? DEFAULT_CONFIG.pitchLimits.max,
  };

  const cfg: ResolvedInteractionConfig = {
    autoRotate: config?.autoRotate ?? DEFAULT_CONFIG.autoRotate,
    autoRotateSpeed,
    damping: config?.damping ?? DEFAULT_CONFIG.damping,
    zoom,
    pitchLimits,
  };

  const state: VisChartInteractionState = {
    rotation: { yaw: 0, pitch: 0, roll: 0 },
    velocity: [0, 0, 0],
    zoom: 1,
  };

  function update(dt: number) {
    if (cfg.autoRotate) {
      state.velocity[0] += cfg.autoRotateSpeed[0] * dt;
      state.velocity[1] += cfg.autoRotateSpeed[1] * dt;
      state.velocity[2] += cfg.autoRotateSpeed[2] * dt;
    }

    state.rotation.yaw += state.velocity[0] * dt;
    state.rotation.pitch += state.velocity[1] * dt;
    state.rotation.roll += state.velocity[2] * dt;

    state.rotation.pitch = clamp(
      state.rotation.pitch,
      cfg.pitchLimits.min,
      cfg.pitchLimits.max
    );

    state.velocity[0] *= cfg.damping;
    state.velocity[1] *= cfg.damping;
    state.velocity[2] *= cfg.damping;
  }

  function applyDrag(dx: number, dy: number) {
    const sensitivity = 0.005;
    state.velocity[0] += dx * sensitivity;
    state.velocity[1] += dy * sensitivity;
  }

  function applyZoom(delta: number) {
    state.zoom = clamp(
      state.zoom * (1 + delta * cfg.zoom.step),
      cfg.zoom.min,
      cfg.zoom.max
    );
  }

  function reset() {
    state.rotation = { yaw: 0, pitch: 0, roll: 0 };
    state.velocity = [0, 0, 0];
    state.zoom = 1;
  }

  return {
    getState: () => state,
    update,
    applyDrag,
    applyZoom,
    reset,
  };
}
