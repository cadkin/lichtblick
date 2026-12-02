// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import {
  computeLinkPoses,
  KinematicJoint,
  linksMovedByJoints,
  matrixToPose,
  poseToMatrix,
} from "./kinematics";

const ZERO = { x: 0, y: 0, z: 0 };

function joint(partial: Partial<KinematicJoint> & Pick<KinematicJoint, "name">): KinematicJoint {
  return {
    jointType: "revolute",
    origin: { xyz: ZERO, rpy: ZERO },
    parent: "base",
    child: "link",
    axis: { x: 0, y: 0, z: 1 },
    ...partial,
  };
}

function poseOf(
  poses: ReturnType<typeof computeLinkPoses>,
  link: string,
): ReturnType<typeof matrixToPose> {
  return matrixToPose(poses.get(link)!.matrix);
}

describe("computeLinkPoses", () => {
  it("rotates a revolute joint's child about its axis, in radians", () => {
    const poses = computeLinkPoses(
      ["base", "arm", "tip"],
      [
        joint({ name: "j1", parent: "base", child: "arm" }),
        joint({
          name: "j2",
          parent: "arm",
          child: "tip",
          origin: { xyz: { x: 1, y: 0, z: 0 }, rpy: ZERO },
          jointType: "fixed",
        }),
      ],
      new Map([["j1", Math.PI / 2]]),
    );
    const tip = poseOf(poses, "tip");
    // A 90 degree turn about z carries the 1 m offset along x onto y
    expect(tip.position.x).toBeCloseTo(0);
    expect(tip.position.y).toBeCloseTo(1);
    expect(tip.orientation.z).toBeCloseTo(Math.SQRT1_2);
    expect(tip.orientation.w).toBeCloseTo(Math.SQRT1_2);
    expect(poses.get("tip")!.root).toBe("base");
  });

  it("treats continuous joints like revolute ones", () => {
    const poses = computeLinkPoses(
      ["base", "wheel"],
      [joint({ name: "spin", jointType: "continuous", child: "wheel" })],
      new Map([["spin", Math.PI]]),
    );
    expect(poseOf(poses, "wheel").orientation.z).toBeCloseTo(1);
  });

  it("translates a prismatic joint in metres along its axis (no degree conversion)", () => {
    const poses = computeLinkPoses(
      ["base", "slider"],
      [
        joint({
          name: "slide",
          jointType: "prismatic",
          child: "slider",
          axis: { x: 0, y: 2, z: 0 }, // not normalized on purpose
        }),
      ],
      new Map([["slide", 0.25]]),
    );
    const slider = poseOf(poses, "slider");
    expect(slider.position.x).toBeCloseTo(0);
    expect(slider.position.y).toBeCloseTo(0.25);
    expect(slider.position.z).toBeCloseTo(0);
    expect(slider.orientation.w).toBeCloseTo(1);
  });

  it("applies the joint origin before the joint motion", () => {
    const poses = computeLinkPoses(
      ["base", "arm"],
      [
        joint({
          name: "j",
          child: "arm",
          origin: {
            xyz: { x: 0, y: 0, z: 1 },
            rpy: { x: 0, y: 0, z: Math.PI / 2 },
          },
          axis: { x: 1, y: 0, z: 0 },
        }),
      ],
      new Map([["j", 0]]),
    );
    const arm = poseOf(poses, "arm");
    expect(arm.position.z).toBeCloseTo(1);
    expect(arm.orientation.z).toBeCloseTo(Math.SQRT1_2);
  });

  it("leaves fixed, floating and planar joints unmoved and unknown joints at 0", () => {
    const poses = computeLinkPoses(
      ["base", "a", "b", "c"],
      [
        joint({ name: "fixed", jointType: "fixed", child: "a" }),
        joint({
          name: "float",
          jointType: "floating",
          parent: "a",
          child: "b",
        }),
        joint({ name: "unset", parent: "b", child: "c" }),
      ],
      new Map([
        ["fixed", 1],
        ["float", 1],
      ]),
    );
    expect(poseOf(poses, "c").orientation.w).toBeCloseTo(1);
  });

  it("resolves mimic joints from the joint they follow", () => {
    const joints = [
      joint({
        name: "main",
        child: "link1",
        parent: "base",
        jointType: "prismatic",
        axis: { x: 1, y: 0, z: 0 },
      }),
      joint({
        name: "follower",
        child: "link2",
        parent: "base",
        jointType: "prismatic",
        axis: { x: 1, y: 0, z: 0 },
        mimic: { joint: "main", multiplier: -2, offset: 0.1 },
      }),
    ];
    const poses = computeLinkPoses(["base", "link1", "link2"], joints, new Map([["main", 0.5]]));
    expect(poseOf(poses, "link2").position.x).toBeCloseTo(-0.9);

    // An explicit value for the mimic joint wins
    const explicit = computeLinkPoses(
      ["base", "link1", "link2"],
      joints,
      new Map([
        ["main", 0.5],
        ["follower", 0.3],
      ]),
    );
    expect(poseOf(explicit, "link2").position.x).toBeCloseTo(0.3);
  });

  it("survives a mimic cycle", () => {
    const joints = [
      joint({
        name: "a",
        child: "x",
        mimic: { joint: "b", multiplier: 1, offset: 0 },
      }),
      joint({
        name: "b",
        child: "y",
        mimic: { joint: "a", multiplier: 1, offset: 0 },
      }),
    ];
    expect(() => computeLinkPoses(["base", "x", "y"], joints, new Map())).not.toThrow();
  });

  it("gives each disconnected tree its own root and keeps isolated links as roots", () => {
    const poses = computeLinkPoses(
      ["base", "arm", "other", "lonely"],
      [
        joint({ name: "j1", parent: "base", child: "arm" }),
        joint({ name: "j2", parent: "other", child: "arm2" }),
      ],
      new Map(),
    );
    expect(poses.get("arm")!.root).toBe("base");
    expect(poses.get("lonely")!.root).toBe("lonely");
    expect(poses.get("other")!.root).toBe("other");
    // arm2 was not listed as a link, but is reachable from "other"
    expect(poses.get("arm2")!.root).toBe("other");
  });

  it("ignores cyclic kinematic chains instead of looping forever", () => {
    const poses = computeLinkPoses(
      ["a", "b"],
      [
        joint({ name: "j1", parent: "a", child: "b" }),
        joint({ name: "j2", parent: "b", child: "a" }),
      ],
      new Map(),
    );
    expect(poses.size).toBe(0);
  });
});

describe("pose helpers", () => {
  it("round-trips a pose through a matrix", () => {
    const origin = {
      xyz: { x: 1, y: 2, z: 3 },
      rpy: { x: 0.1, y: -0.2, z: 0.3 },
    };
    const pose = matrixToPose(poseToMatrix(origin));
    expect(pose.position).toEqual({ x: 1, y: 2, z: 3 });
    const q = pose.orientation;
    expect(Math.hypot(q.x, q.y, q.z, q.w)).toBeCloseTo(1);
  });
});

describe("linksMovedByJoints", () => {
  // Two robots under one shared root, joined by fixed joints; robot A also has a tool on a fixed joint.
  const robots = [
    joint({ name: "mountA", jointType: "fixed", parent: "root", child: "baseA" }),
    joint({ name: "a1", parent: "baseA", child: "a_link1" }),
    joint({ name: "a2", parent: "a_link1", child: "a_link2" }),
    joint({ name: "a_tool", jointType: "fixed", parent: "a_link2", child: "a_tool0" }),
    joint({ name: "mountB", jointType: "fixed", parent: "root", child: "baseB" }),
    joint({ name: "b1", parent: "baseB", child: "b_link1" }),
    joint({ name: "b2", parent: "b_link1", child: "b_link2" }),
  ];

  it("selects only the named robot's moving links and what is attached below them", () => {
    const moved = linksMovedByJoints(robots, new Set(["a1", "a2"]));
    expect(Array.from(moved).sort()).toEqual(["a_link1", "a_link2", "a_tool0"]);
  });

  it("does not select any link of another robot", () => {
    const moved = linksMovedByJoints(robots, new Set(["a1", "a2"]));
    for (const link of ["baseB", "b_link1", "b_link2", "root", "baseA"]) {
      expect(moved.has(link)).toBe(false);
    }
  });

  it("includes a whole subtree below a joint named in the middle of a chain", () => {
    expect(Array.from(linksMovedByJoints(robots, new Set(["b2"])))).toEqual(["b_link2"]);
    expect(Array.from(linksMovedByJoints(robots, new Set(["b1"]))).sort()).toEqual([
      "b_link1",
      "b_link2",
    ]);
  });

  it("ignores names that are not joints of this robot, selecting nothing", () => {
    expect(linksMovedByJoints(robots, new Set(["other_robot_j1", "a_link1"])).size).toBe(0);
    expect(linksMovedByJoints(robots, new Set()).size).toBe(0);
  });

  it("terminates on cyclic input", () => {
    const cycle = [
      joint({ name: "x", parent: "p", child: "q" }),
      joint({ name: "y", parent: "q", child: "p" }),
    ];
    expect(Array.from(linksMovedByJoints(cycle, new Set(["x"]))).sort()).toEqual(["p", "q"]);
  });
});
