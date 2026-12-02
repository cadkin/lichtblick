// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import {
  computeHandleConfig,
  controlAxisIndex,
  controlCapabilities,
  controlNameForHandle,
} from "./controlHandles";
import { InteractionMode, InteractiveMarkerControl, OrientationMode } from "./types";

function makeControl(
  overrides: Partial<InteractiveMarkerControl> & {
    orientation?: InteractiveMarkerControl["orientation"];
  },
): InteractiveMarkerControl {
  return {
    name: "control",
    orientation: { x: 0, y: 0, z: 0, w: 1 },
    orientation_mode: OrientationMode.INHERIT,
    interaction_mode: InteractionMode.NONE,
    always_visible: false,
    markers: [],
    independent_marker_orientation: false,
    description: "",
    ...overrides,
  };
}

// The orientations used by the standard 6-DoF interactive marker tutorial (not normalized)
const ORIENT_X = { w: 1, x: 1, y: 0, z: 0 };
const ORIENT_Y_UP = { w: 1, x: 0, y: 0, z: 1 };
const ORIENT_Z_UP = { w: 1, x: 0, y: 1, z: 0 };

describe("controlAxisIndex", () => {
  it("maps the 6-DoF tutorial orientations to the X, Y and Z axes", () => {
    expect(controlAxisIndex(ORIENT_X)).toBe(0);
    expect(controlAxisIndex(ORIENT_Y_UP)).toBe(1);
    expect(controlAxisIndex(ORIENT_Z_UP)).toBe(2);
  });

  it("treats an all-zero quaternion as identity", () => {
    expect(controlAxisIndex({ x: 0, y: 0, z: 0, w: 0 })).toBe(0);
  });

  it("returns undefined for axes that are not aligned with X, Y or Z", () => {
    // 45 degrees around Z points the control's X axis between X and Y
    const half = Math.PI / 8;
    expect(controlAxisIndex({ x: 0, y: 0, z: Math.sin(half), w: Math.cos(half) })).toBeUndefined();
  });
});

describe("controlCapabilities", () => {
  it("enables a single axis for MOVE_AXIS and ROTATE_AXIS", () => {
    const move = controlCapabilities(
      makeControl({ interaction_mode: InteractionMode.MOVE_AXIS, orientation: ORIENT_Y_UP }),
    );
    expect(move.translate).toEqual({ x: false, y: true, z: false });
    expect(move.rotate).toEqual({ x: false, y: false, z: false });

    const rotate = controlCapabilities(
      makeControl({ interaction_mode: InteractionMode.ROTATE_AXIS, orientation: ORIENT_Z_UP }),
    );
    expect(rotate.rotate).toEqual({ x: false, y: false, z: true });
    expect(rotate.translate).toEqual({ x: false, y: false, z: false });
  });

  it("enables the plane perpendicular to the control axis for MOVE_PLANE", () => {
    const caps = controlCapabilities(
      makeControl({ interaction_mode: InteractionMode.MOVE_PLANE, orientation: ORIENT_X }),
    );
    expect(caps.translate).toEqual({ x: false, y: true, z: true });
  });

  it("moves in the plane and rotates about the axis for MOVE_ROTATE", () => {
    const caps = controlCapabilities(
      makeControl({ interaction_mode: InteractionMode.MOVE_ROTATE, orientation: ORIENT_Z_UP }),
    );
    expect(caps.translate).toEqual({ x: true, y: true, z: false });
    expect(caps.rotate).toEqual({ x: false, y: false, z: true });
  });

  it("enables all axes for the 3D modes", () => {
    const all = { x: true, y: true, z: true };
    const none = { x: false, y: false, z: false };
    expect(
      controlCapabilities(makeControl({ interaction_mode: InteractionMode.MOVE_3D })),
    ).toMatchObject({
      translate: all,
      rotate: none,
    });
    expect(
      controlCapabilities(makeControl({ interaction_mode: InteractionMode.ROTATE_3D })),
    ).toMatchObject({
      translate: none,
      rotate: all,
    });
    expect(
      controlCapabilities(makeControl({ interaction_mode: InteractionMode.MOVE_ROTATE_3D })),
    ).toMatchObject({ translate: all, rotate: all });
  });

  it("maps FIXED orientation mode to world space", () => {
    const caps = controlCapabilities(
      makeControl({
        interaction_mode: InteractionMode.MOVE_AXIS,
        orientation_mode: OrientationMode.FIXED,
      }),
    );
    expect(caps.space).toBe("world");
  });

  it("flags unsupported controls", () => {
    expect(
      controlCapabilities(makeControl({ interaction_mode: InteractionMode.BUTTON }))
        .unsupportedReason,
    ).toBeDefined();
    expect(
      controlCapabilities(makeControl({ interaction_mode: InteractionMode.MENU }))
        .unsupportedReason,
    ).toBeDefined();
    const half = Math.PI / 8;
    expect(
      controlCapabilities(
        makeControl({
          interaction_mode: InteractionMode.MOVE_AXIS,
          orientation: { x: 0, y: 0, z: Math.sin(half), w: Math.cos(half) },
        }),
      ).unsupportedReason,
    ).toBeDefined();
  });
});

describe("computeHandleConfig", () => {
  const sixDof = [
    makeControl({
      name: "move_x",
      orientation: ORIENT_X,
      interaction_mode: InteractionMode.MOVE_AXIS,
    }),
    makeControl({
      name: "move_z",
      orientation: ORIENT_Z_UP,
      interaction_mode: InteractionMode.MOVE_AXIS,
    }),
    makeControl({
      name: "move_y",
      orientation: ORIENT_Y_UP,
      interaction_mode: InteractionMode.MOVE_AXIS,
    }),
    makeControl({
      name: "rotate_x",
      orientation: ORIENT_X,
      interaction_mode: InteractionMode.ROTATE_AXIS,
    }),
    makeControl({
      name: "rotate_z",
      orientation: ORIENT_Z_UP,
      interaction_mode: InteractionMode.ROTATE_AXIS,
    }),
    makeControl({
      name: "rotate_y",
      orientation: ORIENT_Y_UP,
      interaction_mode: InteractionMode.ROTATE_AXIS,
    }),
  ];

  it("combines the 6-DoF tutorial controls into one translate and one rotate gizmo", () => {
    const config = computeHandleConfig(sixDof);
    expect(config.translate).toEqual({ axes: { x: true, y: true, z: true }, space: "local" });
    expect(config.rotate).toEqual({ axes: { x: true, y: true, z: true }, space: "local" });
    expect(config.warnings).toEqual([]);
  });

  it("only creates the gizmos that the controls need", () => {
    const config = computeHandleConfig([sixDof[0]!]);
    expect(config.translate?.axes).toEqual({ x: true, y: false, z: false });
    expect(config.rotate).toBeUndefined();
  });

  it("falls back to local space and warns when orientation modes conflict", () => {
    const config = computeHandleConfig([
      makeControl({
        interaction_mode: InteractionMode.MOVE_AXIS,
        orientation_mode: OrientationMode.FIXED,
      }),
      makeControl({
        orientation: ORIENT_Y_UP,
        interaction_mode: InteractionMode.MOVE_AXIS,
        orientation_mode: OrientationMode.INHERIT,
      }),
    ]);
    expect(config.translate?.space).toBe("local");
    expect(config.translate?.axes).toEqual({ x: true, y: true, z: false });
    expect(config.warnings).toHaveLength(1);
  });

  it("warns about VIEW_FACING and unsupported controls without creating gizmos for them", () => {
    const config = computeHandleConfig([
      makeControl({ name: "button", interaction_mode: InteractionMode.BUTTON }),
      makeControl({ name: "facing", orientation_mode: OrientationMode.VIEW_FACING }),
    ]);
    expect(config.translate).toBeUndefined();
    expect(config.rotate).toBeUndefined();
    expect(config.warnings).toHaveLength(2);
  });
});

describe("controlNameForHandle", () => {
  const controls = [
    makeControl({
      name: "move_x",
      orientation: ORIENT_X,
      interaction_mode: InteractionMode.MOVE_AXIS,
    }),
    makeControl({
      name: "move_y",
      orientation: ORIENT_Y_UP,
      interaction_mode: InteractionMode.MOVE_AXIS,
    }),
    makeControl({
      name: "rotate_z",
      orientation: ORIENT_Z_UP,
      interaction_mode: InteractionMode.ROTATE_AXIS,
    }),
  ];

  it("finds the control that enables the grabbed axis", () => {
    expect(controlNameForHandle(controls, "translate", "X")).toBe("move_x");
    expect(controlNameForHandle(controls, "translate", "Y")).toBe("move_y");
    expect(controlNameForHandle(controls, "rotate", "Z")).toBe("rotate_z");
  });

  it("prefers a control that covers the whole handle", () => {
    const withPlane = [
      ...controls,
      makeControl({
        name: "plane_xy",
        orientation: ORIENT_Z_UP,
        interaction_mode: InteractionMode.MOVE_PLANE,
      }),
    ];
    // ORIENT_Z_UP has its control axis along Z, so MOVE_PLANE covers the XY plane
    expect(controlNameForHandle(withPlane, "translate", "XY")).toBe("plane_xy");
  });

  it("falls back to a control that enables part of the handle, then to the first control", () => {
    expect(controlNameForHandle(controls, "translate", "XY")).toBe("move_x");
    expect(controlNameForHandle(controls, "rotate", "X")).toBe("move_x");
    expect(controlNameForHandle([], "translate", "X")).toBe("");
  });
});
