// src/components/labs/vischart/VisChart.tsx
"use client";

import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { useEffect, useRef } from "react";

import { createVisChartController } from "@/core/labs/vischart";
import type { VisChartFrame } from "@/lib/labs/vischart";
import { VisChartScene } from "./VisChartScene";

type VisChartProps = {
  frame: VisChartFrame;
};

export function VisChart({ frame }: VisChartProps) {
  const controllerRef = useRef(createVisChartController());

  // update frame
  useEffect(() => {
    controllerRef.current.setFrame(frame);
  }, [frame]);

  return (
    <Canvas camera={{ position: [0, 0, 8], fov: 50 }}>
      <ambientLight intensity={0.6} />
      <pointLight position={[10, 10, 10]} intensity={1} />

      <VisChartScene controller={controllerRef.current} />

      <OrbitControls enablePan={false} />
    </Canvas>
  );
}
