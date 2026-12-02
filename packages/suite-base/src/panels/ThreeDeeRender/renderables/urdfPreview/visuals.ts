// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import type { UrdfRobot, UrdfVisual } from "@lichtblick/den/urdf";

export type GhostVisual = { link: string; index: number; visual: UrdfVisual };

/**
 * The visuals a URDF layer draws for the given display mode: visuals unless "collision", and
 * colliders for "collision" or for links without visuals in "auto". The ghost mirrors this so it
 * always looks like the robot it is a copy of.
 */
export function selectVisuals(
  robot: UrdfRobot,
  displayMode: "auto" | "visual" | "collision",
): GhostVisual[] {
  const result: GhostVisual[] = [];
  for (const link of robot.links.values()) {
    if (displayMode !== "collision") {
      link.visuals.forEach((visual, index) => result.push({ link: link.name, index, visual }));
    }
    const renderCollision =
      displayMode === "collision" || (displayMode === "auto" && link.visuals.length === 0);
    if (renderCollision) {
      link.colliders.forEach((visual, index) => result.push({ link: link.name, index, visual }));
    }
  }
  return result;
}
