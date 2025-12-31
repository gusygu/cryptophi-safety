// src/components/labs/vischart/VisChartScene.tsx
"use client";

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

import type { VisChartController } from "@/core/labs/vischart";
import { VisChartNode } from "./VisChartNode";
import { VisChartEdge } from "./VisChartEdge";

type Props = {
  controller: VisChartController;
};

export function VisChartScene({ controller }: Props) {
  const groupRef = useRef<THREE.Group>(null);
  const axes = useMemo(() => new THREE.AxesHelper(4), []);
  const grid = useMemo(
    () => new THREE.GridHelper(10, 20, 0x334155, 0x111827),
    []
  );

  useFrame((_, dt) => {
    controller.tick(dt);
    const { rotation } = controller.getState();
    if (groupRef.current) {
      groupRef.current.rotation.set(rotation.x, rotation.y, rotation.z);
    }
  });

  const frame = controller.getState().cycle?.frame;
  if (!frame) return null;

  return (
    <group ref={groupRef}>
      <primitive object={grid} />
      <primitive object={axes} />
      {frame.edges.map((e) => (
        <VisChartEdge key={`${e.from}-${e.to}`} edge={e} frame={frame} />
      ))}
      {frame.nodes.map((n) => (
        <VisChartNode key={n.id} node={n} />
      ))}
    </group>
  );
}
