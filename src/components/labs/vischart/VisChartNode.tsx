// src/components/labs/vischart/VisChartNode.tsx
"use client";

import { Text } from "@react-three/drei";

import type { VisChartNode as Node } from "@/lib/labs/vischart";

type Props = {
  node: Node;
};

const DEFAULT_COLOR = "#9ca3af"; // neutral grey baseline

export function VisChartNode({ node }: Props) {
  const radius = Math.max(0.12, node.size ?? 0.18);
  const color = DEFAULT_COLOR;
  const walletFrac = Number.isFinite(node.walletFrac) ? node.walletFrac! : 0;
  const pctLabel = `${Math.round(Math.max(walletFrac, 0) * 1000) / 10}%`;

  return (
    <group position={node.position}>
      <mesh>
        <sphereGeometry args={[radius, 28, 28]} />
        <meshStandardMaterial
          color={color}
          roughness={0.25}
          metalness={0.65}
        />
      </mesh>

      <group position={[0, radius + 0.16, 0]}>
        <Text
          fontSize={0.22}
          color="#e5e7eb"
          anchorX="center"
          anchorY="middle"
          outlineColor="#0f172a"
          outlineWidth={0.012}
        >
          {node.id}
        </Text>
        <Text
          position={[0, -0.22, 0]}
          fontSize={0.15}
          color="#cbd5e1"
          anchorX="center"
          anchorY="middle"
          outlineColor="#0f172a"
          outlineWidth={0.01}
        >
          {pctLabel}
        </Text>
      </group>
    </group>
  );
}
