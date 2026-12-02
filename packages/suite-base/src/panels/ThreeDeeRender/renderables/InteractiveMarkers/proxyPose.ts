// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import * as THREE from "three";

import type { HandleSpace } from "./controlHandles";
import type { Pose } from "../../transforms";

/**
 * Gizmos are attached to a proxy object rather than to the marker itself because the axes a user
 * drags along depend on the control's orientation mode:
 *
 * - "local" (INHERIT): the proxy sits at the marker's pose in the render frame, so its axes are
 *   the marker's axes.
 * - "world" (FIXED): the proxy sits at the marker's position but has the orientation of the
 *   marker's parent frame, so its axes are the parent frame's axes.
 *
 * Dragging moves the proxy; `markerPoseFromProxy` turns the proxy's new pose back into the
 * marker's pose in its own frame, which is what gets sent to the server in feedback messages.
 */
export type ProxyPose = {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
};

export type DragSnapshot = {
  space: HandleSpace;
  /** Transform from the marker's parent frame into the render frame at drag start */
  frameInRender: THREE.Matrix4;
  /** Marker pose in its parent frame at drag start */
  markerInFrame: THREE.Matrix4;
  /** Proxy pose in the render frame at drag start */
  proxyStart: ProxyPose;
};

const tempMatrix = new THREE.Matrix4();
const tempPos = new THREE.Vector3();
const tempScale = new THREE.Vector3();
const tempQuat = new THREE.Quaternion();
const tempFrameQuat = new THREE.Quaternion();
const tempMarkerPos = new THREE.Vector3();
const tempMarkerQuat = new THREE.Quaternion();
const UNIT_SCALE = new THREE.Vector3(1, 1, 1);

export function poseToMatrix(out: THREE.Matrix4, pose: Pose): THREE.Matrix4 {
  const q = tempQuat.set(
    pose.orientation.x,
    pose.orientation.y,
    pose.orientation.z,
    pose.orientation.w,
  );
  if (q.lengthSq() === 0) {
    q.identity();
  } else {
    q.normalize();
  }
  return out.compose(tempPos.set(pose.position.x, pose.position.y, pose.position.z), q, UNIT_SCALE);
}

export function matrixToPose(matrix: THREE.Matrix4): Pose {
  matrix.decompose(tempPos, tempQuat, tempScale);
  return {
    position: { x: tempPos.x, y: tempPos.y, z: tempPos.z },
    orientation: { x: tempQuat.x, y: tempQuat.y, z: tempQuat.z, w: tempQuat.w },
  };
}

/**
 * Transform from the marker's parent frame into the render frame, recovered from the marker's pose
 * in both frames: `markerInRender = frameInRender * markerInFrame`.
 */
export function frameInRenderFromMarker(
  out: THREE.Matrix4,
  markerInRender: THREE.Matrix4,
  markerInFrame: THREE.Matrix4,
): THREE.Matrix4 {
  return out.copy(markerInRender).multiply(tempMatrix.copy(markerInFrame).invert());
}

/** Places `out` where the gizmo for the given space belongs, in the render frame. */
export function proxyPoseFromMarker(
  out: ProxyPose,
  space: HandleSpace,
  markerInRender: THREE.Matrix4,
  frameInRender: THREE.Matrix4,
): void {
  markerInRender.decompose(out.position, out.quaternion, tempScale);
  if (space === "world") {
    frameInRender.decompose(tempPos, out.quaternion, tempScale);
  }
}

/** Marker pose in its parent frame, given where the user dragged the proxy to. */
export function markerPoseFromProxy(
  out: THREE.Matrix4,
  snapshot: DragSnapshot,
  proxy: ProxyPose,
): THREE.Matrix4 {
  if (snapshot.space === "local") {
    tempMatrix.compose(proxy.position, proxy.quaternion, UNIT_SCALE);
    return out.copy(snapshot.frameInRender).invert().multiply(tempMatrix);
  }

  snapshot.frameInRender.decompose(tempPos, tempFrameQuat, tempScale);
  const frameQuatInv = tempFrameQuat.clone().invert();

  // Translation and rotation deltas expressed along the parent frame's axes
  const deltaPosition = proxy.position
    .clone()
    .sub(snapshot.proxyStart.position)
    .applyQuaternion(frameQuatInv);
  const deltaRotation = frameQuatInv.clone().multiply(proxy.quaternion);

  snapshot.markerInFrame.decompose(tempMarkerPos, tempMarkerQuat, tempScale);
  tempMarkerPos.add(deltaPosition);
  tempMarkerQuat.premultiply(deltaRotation).normalize();
  return out.compose(tempMarkerPos, tempMarkerQuat, UNIT_SCALE);
}
