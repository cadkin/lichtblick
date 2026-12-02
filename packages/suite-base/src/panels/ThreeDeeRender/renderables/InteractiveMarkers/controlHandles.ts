// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import * as THREE from "three";

import { InteractionMode, InteractiveMarkerControl, OrientationMode } from "./types";
import type { Quaternion } from "../../ros";

export type HandleMode = "translate" | "rotate";

/** Which handle space a gizmo works in: relative to the marker (local) or its parent frame (world). */
export type HandleSpace = "local" | "world";

export type AxisFlags = { x: boolean; y: boolean; z: boolean };

export type ControlCapabilities = {
  translate: AxisFlags;
  rotate: AxisFlags;
  space: HandleSpace;
  /** Set when the control can not be mapped to gizmo handles (e.g. an arbitrary axis, MENU/BUTTON) */
  unsupportedReason: string | undefined;
};

export type HandleConfig = {
  axes: AxisFlags;
  space: HandleSpace;
};

export type MarkerHandleConfig = {
  translate: HandleConfig | undefined;
  rotate: HandleConfig | undefined;
  /** Human readable descriptions of controls that were ignored or only approximated */
  warnings: string[];
};

const AXIS_TOLERANCE = 0.99;
const tempVec = new THREE.Vector3();
const tempQuat = new THREE.Quaternion();

const NO_AXES: AxisFlags = { x: false, y: false, z: false };
const ALL_AXES: AxisFlags = { x: true, y: true, z: true };

function axisFlag(index: 0 | 1 | 2): AxisFlags {
  return { x: index === 0, y: index === 1, z: index === 2 };
}

/** The two axes perpendicular to `index`, i.e. the plane whose normal is the control axis */
function planeFlags(index: 0 | 1 | 2): AxisFlags {
  return { x: index !== 0, y: index !== 1, z: index !== 2 };
}

/**
 * The control axis is the control's X axis rotated by the control's orientation. Returns the index
 * (0=X, 1=Y, 2=Z, sign ignored) of the marker axis it is aligned with, or undefined if it points
 * in some other direction. An all-zero quaternion is treated as identity, like rviz does.
 */
export function controlAxisIndex(orientation: Quaternion): 0 | 1 | 2 | undefined {
  tempQuat.set(orientation.x, orientation.y, orientation.z, orientation.w);
  if (tempQuat.lengthSq() === 0) {
    tempQuat.identity();
  } else {
    tempQuat.normalize();
  }
  tempVec.set(1, 0, 0).applyQuaternion(tempQuat);
  const abs = [Math.abs(tempVec.x), Math.abs(tempVec.y), Math.abs(tempVec.z)] as const;
  const max = Math.max(...abs);
  if (max < AXIS_TOLERANCE) {
    return undefined;
  }
  return abs[0] === max ? 0 : abs[1] === max ? 1 : 2;
}

export function controlCapabilities(control: InteractiveMarkerControl): ControlCapabilities {
  const space: HandleSpace = control.orientation_mode === OrientationMode.FIXED ? "world" : "local";
  const none: ControlCapabilities = {
    translate: NO_AXES,
    rotate: NO_AXES,
    space,
    unsupportedReason: undefined,
  };

  switch (control.interaction_mode) {
    case InteractionMode.NONE:
      return none;
    case InteractionMode.MENU:
    case InteractionMode.BUTTON:
      return { ...none, unsupportedReason: "MENU and BUTTON controls are not supported" };
    case InteractionMode.MOVE_3D:
      return { ...none, translate: ALL_AXES };
    case InteractionMode.ROTATE_3D:
      return { ...none, rotate: ALL_AXES };
    case InteractionMode.MOVE_ROTATE_3D:
      return { ...none, translate: ALL_AXES, rotate: ALL_AXES };
    case InteractionMode.MOVE_AXIS:
    case InteractionMode.MOVE_PLANE:
    case InteractionMode.ROTATE_AXIS:
    case InteractionMode.MOVE_ROTATE: {
      const index = controlAxisIndex(control.orientation);
      if (index == undefined) {
        return {
          ...none,
          unsupportedReason:
            "controls with an axis that is not aligned to X, Y or Z are not supported",
        };
      }
      switch (control.interaction_mode) {
        case InteractionMode.MOVE_AXIS:
          return { ...none, translate: axisFlag(index) };
        case InteractionMode.MOVE_PLANE:
          return { ...none, translate: planeFlags(index) };
        case InteractionMode.ROTATE_AXIS:
          return { ...none, rotate: axisFlag(index) };
        default:
          return { ...none, translate: planeFlags(index), rotate: axisFlag(index) };
      }
    }
    default:
      return { ...none, unsupportedReason: `unknown interaction mode ${control.interaction_mode}` };
  }
}

function mergeFlags(a: AxisFlags, b: AxisFlags): AxisFlags {
  return { x: a.x || b.x, y: a.y || b.y, z: a.z || b.z };
}

function anyAxis(flags: AxisFlags): boolean {
  return flags.x || flags.y || flags.z;
}

/**
 * Combines all controls of an interactive marker into the settings for one translate and one
 * rotate gizmo. A gizmo has a single space, so if controls that enable the same gizmo disagree
 * the marker's own frame ("local") wins and a warning is reported.
 */
export function computeHandleConfig(
  controls: readonly InteractiveMarkerControl[],
): MarkerHandleConfig {
  const config: MarkerHandleConfig = { translate: undefined, rotate: undefined, warnings: [] };

  for (const control of controls) {
    const caps = controlCapabilities(control);
    if (caps.unsupportedReason != undefined) {
      config.warnings.push(`Control "${control.name}": ${caps.unsupportedReason}`);
    }
    if (control.orientation_mode === OrientationMode.VIEW_FACING) {
      config.warnings.push(
        `Control "${control.name}": VIEW_FACING orientation is treated as INHERIT`,
      );
    }

    for (const mode of ["translate", "rotate"] as const) {
      const axes = caps[mode];
      if (!anyAxis(axes)) {
        continue;
      }
      const existing = config[mode];
      if (!existing) {
        config[mode] = { axes, space: caps.space };
      } else {
        if (existing.space !== caps.space) {
          existing.space = "local";
          config.warnings.push(
            `Controls with different orientation modes enable the same ${mode} handles; using INHERIT`,
          );
        }
        existing.axes = mergeFlags(existing.axes, axes);
      }
    }
  }

  return config;
}

/**
 * Picks the control that a user interaction with a gizmo handle belongs to, for reporting in
 * feedback messages. `handle` is the TransformControls axis name that was grabbed ("X", "XY",
 * "XYZ", "E", "XYZE", ...). Prefers a control that enables all of the handle's axes, then one that
 * enables any of them, and finally falls back to the first control.
 */
export function controlNameForHandle(
  controls: readonly InteractiveMarkerControl[],
  mode: HandleMode,
  handle: string,
): string {
  const letters = handle.includes("E") ? "XYZ" : handle;
  const wanted = (["X", "Y", "Z"] as const).filter((letter) => letters.includes(letter));
  const flagFor = (axes: AxisFlags, letter: "X" | "Y" | "Z"): boolean =>
    letter === "X" ? axes.x : letter === "Y" ? axes.y : axes.z;

  let anyMatch: InteractiveMarkerControl | undefined;
  for (const control of controls) {
    const axes = controlCapabilities(control)[mode];
    if (wanted.length > 0 && wanted.every((letter) => flagFor(axes, letter))) {
      return control.name;
    }
    if (!anyMatch && wanted.some((letter) => flagFor(axes, letter))) {
      anyMatch = control;
    }
  }
  return (anyMatch ?? controls[0])?.name ?? "";
}
