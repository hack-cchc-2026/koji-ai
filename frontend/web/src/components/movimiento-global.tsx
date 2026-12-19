"use client";

import { MotionConfig } from "motion/react";
import type { ReactNode } from "react";

/** Todas las animaciones de Motion respetan «reducir movimiento» del sistema. */
export function MovimientoGlobal({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
