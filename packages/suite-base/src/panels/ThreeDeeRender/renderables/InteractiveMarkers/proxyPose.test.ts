// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import * as THREE from "three";

import type { HandleSpace } from "./controlHandles";
import {
  DragSnapshot,
  ProxyPose,
  frameInRenderFromMarker,
  markerPoseFromProxy,
  matrixToPose,
  poseToMatrix,
  proxyPoseFromMarker,
} from "./proxyPose";

function matrixFrom(position: [number, number, number], euler: [number, number, number]) {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...euler)),
    new THREE.Vector3(1, 1, 1),
  );
}

function expectMatricesClose(actual: THREE.Matrix4, expected: THREE.Matrix4) {
  actual.elements.forEach((value, i) => {
    expect(value).toBeCloseTo(expected.elements[i]!, 6);
  });
}

function setup(space: HandleSpace) {
  // The parent frame is translated and rotated 90 degrees about Z in the render frame
  const frameInRender = matrixFrom([1, 2, 3], [0, 0, Math.PI / 2]);
  // The marker sits at (0.5, 0, 0) in its frame, tilted a little
  const markerInFrame = matrixFrom([0.5, 0, 0], [0.3, 0, 0]);
  const markerInRender = frameInRender.clone().multiply(markerInFrame);

  const proxyStart: ProxyPose = {
    position: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
  };
  proxyPoseFromMarker(proxyStart, space, markerInRender, frameInRender);

  const snapshot: DragSnapshot = { space, frameInRender, markerInFrame, proxyStart };
  return { frameInRender, markerInFrame, markerInRender, proxyStart, snapshot };
}

describe("poseToMatrix / matrixToPose", () => {
  it("round trips poses and treats a zero quaternion as identity", () => {
    const pose = {
      position: { x: 1, y: -2, z: 3 },
      orientation: { x: 0, y: 0, z: Math.sin(0.4), w: Math.cos(0.4) },
    };
    const result = matrixToPose(poseToMatrix(new THREE.Matrix4(), pose));
    expect(result.position).toEqual(pose.position);
    expect(result.orientation.z).toBeCloseTo(pose.orientation.z);
    expect(result.orientation.w).toBeCloseTo(pose.orientation.w);

    const identity = matrixToPose(
      poseToMatrix(new THREE.Matrix4(), {
        position: { x: 0, y: 0, z: 0 },
        orientation: { x: 0, y: 0, z: 0, w: 0 },
      }),
    );
    expect(identity.orientation).toEqual({ x: 0, y: 0, z: 0, w: 1 });
  });
});

describe("frameInRenderFromMarker", () => {
  it("recovers the frame transform from the marker's two poses", () => {
    const { frameInRender, markerInFrame, markerInRender } = setup("local");
    const recovered = frameInRenderFromMarker(new THREE.Matrix4(), markerInRender, markerInFrame);
    expectMatricesClose(recovered, frameInRender);
  });
});

describe("proxyPoseFromMarker", () => {
  it("places a local proxy at the marker's pose", () => {
    const { markerInRender, proxyStart } = setup("local");
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    markerInRender.decompose(position, quaternion, new THREE.Vector3());
    expect(proxyStart.position.distanceTo(position)).toBeCloseTo(0);
    expect(proxyStart.quaternion.angleTo(quaternion)).toBeCloseTo(0);
  });

  it("places a world proxy at the marker's position with the parent frame's orientation", () => {
    const { markerInRender, frameInRender, proxyStart } = setup("world");
    const markerPosition = new THREE.Vector3().setFromMatrixPosition(markerInRender);
    const frameQuaternion = new THREE.Quaternion().setFromRotationMatrix(frameInRender);
    expect(proxyStart.position.distanceTo(markerPosition)).toBeCloseTo(0);
    expect(proxyStart.quaternion.angleTo(frameQuaternion)).toBeCloseTo(0);
  });
});

describe("markerPoseFromProxy", () => {
  it.each([
    "local",
    "world",
  ] as const)("returns the original pose if the %s proxy did not move", (space) => {
    const { snapshot, markerInFrame, proxyStart } = setup(space);
    const result = markerPoseFromProxy(new THREE.Matrix4(), snapshot, {
      position: proxyStart.position.clone(),
      quaternion: proxyStart.quaternion.clone(),
    });
    expectMatricesClose(result, markerInFrame);
  });

  it("moves along the marker's own axes in local space", () => {
    const { snapshot, markerInFrame, proxyStart } = setup("local");
    // Drag 2 units along the proxy's local X axis, which is the marker's X axis
    const localX = new THREE.Vector3(1, 0, 0).applyQuaternion(proxyStart.quaternion);
    const dragged: ProxyPose = {
      position: proxyStart.position.clone().addScaledVector(localX, 2),
      quaternion: proxyStart.quaternion.clone(),
    };

    const result = markerPoseFromProxy(new THREE.Matrix4(), snapshot, dragged);

    const expected = markerInFrame.clone().multiply(matrixFrom([2, 0, 0], [0, 0, 0]));
    expectMatricesClose(result, expected);
  });

  it("moves along the parent frame's axes in world space", () => {
    const { snapshot, markerInFrame, proxyStart, frameInRender } = setup("world");
    // The frame is rotated 90 degrees about Z, so the frame's X axis is the render frame's Y axis
    const frameX = new THREE.Vector3(1, 0, 0).transformDirection(frameInRender);
    const dragged: ProxyPose = {
      position: proxyStart.position.clone().addScaledVector(frameX, 2),
      quaternion: proxyStart.quaternion.clone(),
    };

    const result = markerPoseFromProxy(new THREE.Matrix4(), snapshot, dragged);

    const position = new THREE.Vector3().setFromMatrixPosition(result);
    const startPosition = new THREE.Vector3().setFromMatrixPosition(markerInFrame);
    expect(position.x - startPosition.x).toBeCloseTo(2);
    expect(position.y - startPosition.y).toBeCloseTo(0);
    expect(position.z - startPosition.z).toBeCloseTo(0);
    // Orientation is untouched
    const resultQuat = new THREE.Quaternion().setFromRotationMatrix(result);
    const startQuat = new THREE.Quaternion().setFromRotationMatrix(markerInFrame);
    expect(resultQuat.angleTo(startQuat)).toBeCloseTo(0);
  });

  it("rotates about the marker's own axis in local space", () => {
    const { snapshot, markerInFrame, proxyStart } = setup("local");
    const delta = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 3);
    const dragged: ProxyPose = {
      position: proxyStart.position.clone(),
      quaternion: proxyStart.quaternion.clone().multiply(delta),
    };

    const result = markerPoseFromProxy(new THREE.Matrix4(), snapshot, dragged);

    // Rotating about the marker's local Z leaves its position alone
    const expected = markerInFrame
      .clone()
      .multiply(new THREE.Matrix4().makeRotationFromQuaternion(delta));
    expectMatricesClose(result, expected);
  });

  it("rotates about the parent frame's axis in world space", () => {
    const { snapshot, markerInFrame, proxyStart } = setup("world");
    // A local rotation of the world proxy is a rotation about the parent frame's axis
    const delta = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 3);
    const dragged: ProxyPose = {
      position: proxyStart.position.clone(),
      quaternion: proxyStart.quaternion.clone().multiply(delta),
    };

    const result = markerPoseFromProxy(new THREE.Matrix4(), snapshot, dragged);

    const markerQuat = new THREE.Quaternion().setFromRotationMatrix(markerInFrame);
    const expectedQuat = delta.clone().multiply(markerQuat);
    const resultQuat = new THREE.Quaternion().setFromRotationMatrix(result);
    expect(resultQuat.angleTo(expectedQuat)).toBeCloseTo(0);
    expect(
      new THREE.Vector3()
        .setFromMatrixPosition(result)
        .distanceTo(new THREE.Vector3().setFromMatrixPosition(markerInFrame)),
    ).toBeCloseTo(0);
  });
});
