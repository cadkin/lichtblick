// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import type { UrdfLink, UrdfRobot, UrdfVisual } from "@lichtblick/den/urdf";

import { selectVisuals } from "./visuals";

const ORIGIN = { xyz: { x: 0, y: 0, z: 0 }, rpy: { x: 0, y: 0, z: 0 } };
const visual = (radius: number): UrdfVisual => ({
  origin: ORIGIN,
  geometry: { geometryType: "sphere", radius },
});

function robot(links: UrdfLink[]): UrdfRobot {
  return {
    name: "r",
    links: new Map(links.map((link) => [link.name, link])),
    joints: new Map(),
    materials: new Map(),
  };
}

const withBoth: UrdfLink = {
  name: "both",
  visuals: [visual(1), visual(2)],
  colliders: [visual(3)],
};
const collisionOnly: UrdfLink = { name: "collisionOnly", visuals: [], colliders: [visual(4)] };
const r = robot([withBoth, collisionOnly]);

describe("selectVisuals", () => {
  it("auto: visuals, falling back to colliders for links without visuals", () => {
    expect(selectVisuals(r, "auto").map((v) => [v.link, v.index])).toEqual([
      ["both", 0],
      ["both", 1],
      ["collisionOnly", 0],
    ]);
  });

  it("visual: only visuals", () => {
    expect(selectVisuals(r, "visual").map((v) => v.link)).toEqual(["both", "both"]);
  });

  it("collision: only colliders", () => {
    expect(selectVisuals(r, "collision").map((v) => [v.link, v.index])).toEqual([
      ["both", 0],
      ["collisionOnly", 0],
    ]);
  });

  it("uses the (prefixed) link name from the link itself", () => {
    const prefixed = robot([{ name: "pre_base", visuals: [visual(1)], colliders: [] }]);
    expect(selectVisuals(prefixed, "auto")[0]?.link).toBe("pre_base");
  });
});
