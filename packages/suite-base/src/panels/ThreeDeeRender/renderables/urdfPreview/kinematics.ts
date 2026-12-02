// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { mat4, quat, vec3 } from "gl-matrix";

import { eulerToQuaternion } from "@lichtblick/suite-base/util/geometry";

type Vec3 = { x: number; y: number; z: number };

/** The subset of a URDF joint needed for forward kinematics. */
export type KinematicJoint = {
  name: string;
  jointType: "fixed" | "continuous" | "revolute" | "planar" | "prismatic" | "floating";
  origin: { xyz: Vec3; rpy: Vec3 };
  parent: string;
  child: string;
  axis: Vec3;
  mimic?: { joint: string; multiplier: number; offset: number };
};

export type LinkPose = {
  /** The link at the top of the kinematic tree this pose is relative to. */
  root: string;
  /** Pose of the link in the frame of `root`. */
  matrix: mat4;
};

const MAX_MIMIC_DEPTH = 8;

const tempQuat = quat.create();
const tempAxis = vec3.create();
const tempPosition = vec3.create();

/** Matrix for a pose given as xyz + URDF roll/pitch/yaw. */
export function poseToMatrix(origin: { xyz: Vec3; rpy: Vec3 }): mat4 {
  const q = eulerToQuaternion(origin.rpy);
  return mat4.fromRotationTranslation(
    mat4.create(),
    quat.set(tempQuat, q.x, q.y, q.z, q.w),
    vec3.set(tempAxis, origin.xyz.x, origin.xyz.y, origin.xyz.z),
  );
}

/** Splits a rigid-transform matrix into a position and unit quaternion. */
export function matrixToPose(matrix: mat4): {
  position: Vec3;
  orientation: { x: number; y: number; z: number; w: number };
} {
  const p = mat4.getTranslation(tempPosition, matrix);
  const q = mat4.getRotation(tempQuat, matrix);
  return {
    position: { x: p[0], y: p[1], z: p[2] },
    orientation: { x: q[0], y: q[1], z: q[2], w: q[3] },
  };
}

/**
 * The value of a joint, resolving mimic joints from the joint they follow when no value was given
 * for the mimicking joint itself. Unknown joints are at 0.
 */
function jointValue(
  joint: KinematicJoint,
  jointsByName: ReadonlyMap<string, KinematicJoint>,
  values: ReadonlyMap<string, number>,
  depth = 0,
): number {
  const given = values.get(joint.name);
  if (given != undefined) {
    return given;
  }
  const mimic = joint.mimic;
  const followed = mimic ? jointsByName.get(mimic.joint) : undefined;
  if (mimic && followed && depth < MAX_MIMIC_DEPTH) {
    return mimic.multiplier * jointValue(followed, jointsByName, values, depth + 1) + mimic.offset;
  }
  return 0;
}

/** The motion of the joint itself, applied after its origin transform. */
function motionMatrix(joint: KinematicJoint, value: number): mat4 {
  const out = mat4.create();
  const axis = vec3.set(tempAxis, joint.axis.x, joint.axis.y, joint.axis.z);
  if (vec3.length(axis) === 0 || value === 0) {
    return out;
  }
  vec3.normalize(axis, axis);
  switch (joint.jointType) {
    case "revolute":
    case "continuous":
      return mat4.fromQuat(out, quat.setAxisAngle(tempQuat, axis, value));
    case "prismatic":
      return mat4.fromTranslation(out, vec3.scale(axis, axis, value));
    default:
      // fixed; floating and planar joints are not animated
      return out;
  }
}

/**
 * Forward kinematics for every link. Each link's pose is relative to the root of the tree it
 * belongs to (normally the single base link). Links that no joint touches are their own root.
 *
 * @param values joint name to position (radians or metres); missing joints are at 0
 */
export function computeLinkPoses(
  links: Iterable<string>,
  joints: Iterable<KinematicJoint>,
  values: ReadonlyMap<string, number>,
): Map<string, LinkPose> {
  const jointList = Array.from(joints);
  const jointsByName = new Map(jointList.map((joint) => [joint.name, joint]));
  const childrenByParent = new Map<string, KinematicJoint[]>();
  const childLinks = new Set<string>();
  for (const joint of jointList) {
    childLinks.add(joint.child);
    const siblings = childrenByParent.get(joint.parent);
    if (siblings) {
      siblings.push(joint);
    } else {
      childrenByParent.set(joint.parent, [joint]);
    }
  }

  const poses = new Map<string, LinkPose>();
  const visit = (link: string, root: string, matrix: mat4): void => {
    if (poses.has(link)) {
      return; // guards against cyclic input
    }
    poses.set(link, { root, matrix });
    for (const joint of childrenByParent.get(link) ?? []) {
      const childMatrix = mat4.multiply(mat4.create(), matrix, poseToMatrix(joint.origin));
      mat4.multiply(
        childMatrix,
        childMatrix,
        motionMatrix(joint, jointValue(joint, jointsByName, values)),
      );
      visit(joint.child, root, childMatrix);
    }
  };

  const allLinks = Array.from(links);
  for (const link of allLinks) {
    if (!childLinks.has(link)) {
      visit(link, link, mat4.create());
    }
  }
  return poses;
}

/**
 * The links that move with any of the named joints: each named joint's child link and everything
 * below it. Names that are not joints of this robot are ignored, so a message for another robot
 * in a shared URDF selects nothing here.
 */
export function linksMovedByJoints(
  joints: Iterable<KinematicJoint>,
  names: ReadonlySet<string>,
): Set<string> {
  const jointList = Array.from(joints);
  const childrenByParent = new Map<string, KinematicJoint[]>();
  for (const joint of jointList) {
    const siblings = childrenByParent.get(joint.parent);
    if (siblings) {
      siblings.push(joint);
    } else {
      childrenByParent.set(joint.parent, [joint]);
    }
  }
  const moved = new Set<string>();
  const stack = jointList.filter((joint) => names.has(joint.name)).map((joint) => joint.child);
  while (stack.length > 0) {
    const link = stack.pop()!;
    if (moved.has(link)) {
      continue; // also guards against cyclic input
    }
    moved.add(link);
    for (const joint of childrenByParent.get(link) ?? []) {
      stack.push(joint.child);
    }
  }
  return moved;
}
