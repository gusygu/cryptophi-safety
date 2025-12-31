// src/components/labs/vischart/VisChartEdge.tsx
"use client";

import * as THREE from "three";
import { useMemo } from "react";

import type { VisChartEdge as Edge, VisChartFrame } from "@/lib/labs/vischart";

type Props = {
  edge: Edge;
  frame: VisChartFrame;
};

const DEFAULT_BOND_COLOR = "#94a3b8"; // slate/silver

export function VisChartEdge({ edge, frame }: Props) {
  const segment = useMemo(() => {
    const a = frame.nodes.find((n) => n.id === edge.from);
    const b = frame.nodes.find((n) => n.id === edge.to);
    if (!a || !b) return null;

    const p1 = new THREE.Vector3(...a.position);
    const p2 = new THREE.Vector3(...b.position);
    const dir = p2.clone().sub(p1);
    const length = dir.length();
    if (length < 1e-6) return null;

    const mid = p1.clone().add(p2).multiplyScalar(0.5);
    const orientation = new THREE.Quaternion();
    const yAxis = new THREE.Vector3(0, 1, 0);
    orientation.setFromUnitVectors(yAxis, dir.clone().normalize());

    // helper dashed line for extra contrast
    const geom = new THREE.BufferGeometry().setFromPoints([p1, p2]);

    const dashPoints = [];
    const steps = 8;
    let cumulative = 0;
    const distances: number[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const point = p1.clone().lerp(p2, t);
      if (i > 0) {
        cumulative += point.distanceTo(dashPoints[i - 1]);
      }
      dashPoints.push(point);
      distances.push(cumulative);
    }
    const dashGeom = new THREE.BufferGeometry().setFromPoints(dashPoints);
    dashGeom.setAttribute(
      "lineDistance",
      new THREE.Float32BufferAttribute(distances, 1)
    );

    return {
      geom,
      dashGeom,
      endpoints: [p1, p2],
      mid,
      length,
      orientation,
    };
  }, [edge.from, edge.to, frame.nodes]);

  if (!segment) return null;

  const bondColor =
    (edge as any).reactiveColor || edge.color || DEFAULT_BOND_COLOR;
  const tubeRadius = Math.max(0.012, edge.width * 0.06);
  const beadRadius = Math.max(0.04, tubeRadius * 1.25);
  const lineWidth = Math.max(1, edge.width * 0.25);

  return (
    <group>
      {/* Solid cylinder to actually show thickness (linewidth is ignored in WebGL) */}
      <mesh
        position={[segment.mid.x, segment.mid.y, segment.mid.z]}
        quaternion={segment.orientation}
      >
        <cylinderGeometry args={[tubeRadius, tubeRadius, segment.length, 10]} />
        <meshStandardMaterial
          color={bondColor}
          roughness={0.35}
          metalness={0.25}
          emissive={new THREE.Color(bondColor).multiplyScalar(0.08)}
        />
      </mesh>

      {/* Dashed overlay for motion contrast */}
      <line geometry={segment.dashGeom}>
        <lineDashedMaterial
          color={bondColor}
          dashSize={0.18}
          gapSize={0.08}
          linewidth={lineWidth * 0.7}
        />
      </line>

      {segment.endpoints.map((p, i) => (
        <mesh key={i} position={[p.x, p.y, p.z]}>
          <sphereGeometry args={[beadRadius, 10, 10]} />
          <meshStandardMaterial
            color={bondColor}
            roughness={0.35}
            metalness={0.7}
          />
        </mesh>
      ))}
    </group>
  );
}
