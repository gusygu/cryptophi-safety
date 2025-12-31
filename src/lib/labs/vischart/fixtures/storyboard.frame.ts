import type {
  VisChartEdgeInput,
  VisChartNodeInput,
  VisChartStatsSnapshot,
} from "../vischart.types";

type StoryScenario = {
  label: string;
  amp: number;
  vSwap: number;
};

const STORYBOARD_NODES: VisChartNodeInput[] = [
  { id: "BTC", position: [0, 1.4, 0.35] },
  { id: "ETH", position: [1.6, 0, -0.7] },
  { id: "SOL", position: [-1.5, 0.8, -0.8] },
  { id: "ADA", position: [-0.9, -1.2, 0.9] },
  { id: "XRP", position: [1.1, -1.35, -0.15] },
];

const STORYBOARD_EDGES: Array<[string, string]> = [
  ["BTC", "ETH"],
  ["BTC", "SOL"],
  ["BTC", "ADA"],
  ["ETH", "XRP"],
  ["SOL", "XRP"],
  ["ADA", "XRP"],
  ["ETH", "ADA"],
  ["SOL", "ADA"],
];

const STORYBOARD_SCENARIOS: StoryScenario[] = [
  { label: "thin-blue", amp: 0.08, vSwap: 0 },
  { label: "medium-cyan", amp: 0.35, vSwap: 0.35 },
  { label: "thick-green", amp: 1.0, vSwap: 1.0 },
  { label: "thick-red", amp: 1.0, vSwap: -1.0 },
];

function buildEdges(amp: number, vSwap: number): VisChartEdgeInput[] {
  return STORYBOARD_EDGES.map(([from, to]) => ({
    from,
    to,
    amp,
    vSwap,
  }));
}

function cloneNodes(): VisChartNodeInput[] {
  return STORYBOARD_NODES.map((n) => ({ ...n }));
}

export function makeStoryboardSnapshots(): VisChartStatsSnapshot[] {
  const basePreview = STORYBOARD_NODES.map((n) => n.id);

  return STORYBOARD_SCENARIOS.map((scenario) => ({
    t: Date.now(),
    nodes: cloneNodes(),
    edges: buildEdges(scenario.amp, scenario.vSwap),
    previewSymbols: basePreview,
  }));
}
