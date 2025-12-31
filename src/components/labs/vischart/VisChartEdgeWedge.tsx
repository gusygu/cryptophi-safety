"use client";

import { useMemo } from "react";
import * as THREE from "three";

type Vec3 = [number, number, number];

function toV3(v: Vec3) {
  return new THREE.Vector3(v[0], v[1], v[2]);
}

function safePerp(dir: THREE.Vector3) {
  // pick a stable perpendicular direction for the wedge base
  const up = new THREE.Vector3(0, 1, 0);
  const perp = new THREE.Vector3().crossVectors(dir, up);
  if (perp.lengthSq() < 1e-8) {
    // dir almost parallel to up: use X axis fallback
    perp.crossVectors(dir, new THREE.Vector3(1, 0, 0));
  }
  return perp.normalize();
}

export function VisChartEdgeWedge(props: {
  a: Vec3;
  b: Vec3;
  width: number;   // expected in a readable small range (we'll scale here)
  color: string;
  opacity?: number;
}) {
  const { a, b, width, color, opacity = 0.85 } = props;

  const geom = useMemo(() => {
    const A = toV3(a);
    const B = toV3(b);
    const dir = new THREE.Vector3().subVectors(B, A).normalize();

    const perp = safePerp(dir);

    // wedge half-width (tune these constants)
    const w = Math.max(0.004, width * 0.012);

    const A1 = new THREE.Vector3().copy(A).addScaledVector(perp, +w);
    const A2 = new THREE.Vector3().copy(A).addScaledVector(perp, -w);

    const positions = new Float32Array([
      A1.x, A1.y, A1.z,
      A2.x, A2.y, A2.z,
      B.x,  B.y,  B.z,
    ]);

    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    g.setIndex([0, 1, 2]);
    g.computeVertexNormals();
    return g;
  }, [a, b, width]);

  return (
    <mesh geometry={geom}>
      <meshStandardMaterial
        color={color}
        transparent
        opacity={opacity}
        side={THREE.DoubleSide}
        metalness={0.1}
        roughness={0.6}
      />
    </mesh>
  );
}
