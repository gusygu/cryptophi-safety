import type { Marker, Window } from "./types";
import { WINDOW_MARKERS } from "./types";

export function rollWindow(markers: Marker[], next: Marker, capacity = WINDOW_MARKERS): Marker[] {
  const trimmed = markers.length >= capacity ? markers.slice(markers.length - (capacity - 1)) : markers.slice();
  trimmed.push(next);
  return trimmed;
}

export function buildWindow(markers: Marker[], expectedMarkers = WINDOW_MARKERS): Window {
  if (markers.length !== expectedMarkers) {
    throw new Error(`buildWindow expects ${expectedMarkers} markers`);
  }
  const individuals: Window["individuals"] = [];
  for (const marker of markers) {
    individuals.push(...marker.bids, ...marker.asks);
  }
  return { markers, individuals };
}
