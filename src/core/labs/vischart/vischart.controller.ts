import { createVisChartInteraction } from "./vischart.interaction";
import type { VisChartController, VisChartFrame, VisChartState } from "./vischart.types";

/**
 * Central controller wiring interaction (rotation/zoom) with render state.
 */
export function createVisChartController(): VisChartController {
  const interaction = createVisChartInteraction();

  const state: VisChartState = {
    rotation: { x: 0, y: 0, z: 0 },
    zoom: 1,
    cycle: null,
  };

  function setFrame(frame: VisChartFrame) {
    const tickId = (state.cycle?.tickId ?? 0) + 1;
    state.cycle = {
      frame,
      tickId,
      at: Date.now(),
    };
  }

  function tick(dt: number) {
    interaction.update(dt);
    const { rotation, zoom } = interaction.getState();
    state.rotation = {
      x: rotation.pitch,
      y: rotation.yaw,
      z: rotation.roll,
    };
    state.zoom = zoom;
  }

  return {
    getState: () => state,
    setFrame,
    tick,
    reset: () => interaction.reset(),
    applyDrag: (dx, dy) => interaction.applyDrag(dx, dy),
    applyZoom: (delta) => interaction.applyZoom(delta),
  };
}
