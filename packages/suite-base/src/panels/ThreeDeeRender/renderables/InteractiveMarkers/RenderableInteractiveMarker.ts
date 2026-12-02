// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import * as _ from "lodash-es";
import * as THREE from "three";

import { InteractiveMarker, InteractiveMarkerControl, OrientationMode } from "./types";
import { BaseUserData, Renderable } from "../../Renderable";
import { Marker, MarkerType } from "../../ros";
import type { RenderableMarker } from "../markers/RenderableMarker";
import type { RenderableMeshResource } from "../markers/RenderableMeshResource";

export type InteractiveMarkerUserData = BaseUserData & {
  /** The `<ns>/update` topic of the server that owns this marker */
  topic: string;
  marker: InteractiveMarker;
};

const tempQuat = new THREE.Quaternion();
const tempQuat2 = new THREE.Quaternion();

/** Mirrors the validity checks that `TopicMarkers` applies to regular markers */
function hasRenderableGeometry(marker: Marker): boolean {
  switch (marker.type) {
    case MarkerType.LINE_STRIP:
    case MarkerType.LINE_LIST:
      return marker.points.length >= 2;
    case MarkerType.CUBE_LIST:
    case MarkerType.SPHERE_LIST:
    case MarkerType.POINTS:
      return marker.points.length > 0;
    default:
      return true;
  }
}

function setQuaternion(out: THREE.Quaternion, q: { x: number; y: number; z: number; w: number }) {
  out.set(q.x, q.y, q.z, q.w);
  if (out.lengthSq() === 0) {
    out.identity();
  } else {
    out.normalize();
  }
  return out;
}

/**
 * Draws the visual markers of an interactive marker's controls. The object itself sits at the
 * marker's pose in the render frame (kept up to date by `InteractiveMarkers`), with one child
 * group per control that applies the control's orientation.
 */
export class RenderableInteractiveMarker extends Renderable<InteractiveMarkerUserData> {
  public override pickable = false;

  #controlGroups: THREE.Group[] = [];
  #visuals: RenderableMarker[] = [];

  public setMarker(marker: InteractiveMarker): void {
    const prev = this.userData.marker;
    this.userData.marker = marker;
    this.userData.frameId = this.renderer.normalizeFrameId(marker.header.frame_id);
    this.userData.pose = marker.pose;

    if (!_.isEqual(prev.controls, marker.controls) || this.#controlGroups.length === 0) {
      this.#rebuildVisuals();
    }
    this.updateControlOrientations();
  }

  /**
   * Control orientations are relative to the marker for INHERIT controls but relative to the
   * marker's parent frame for FIXED ones, so they need to be redone whenever the marker rotates.
   */
  public updateControlOrientations(): void {
    const { controls, pose } = this.userData.marker;
    const markerInverse = setQuaternion(tempQuat, pose.orientation).invert();
    controls.forEach((control, i) => {
      const group = this.#controlGroups[i];
      if (!group) {
        return;
      }
      group.quaternion.copy(controlGroupOrientation(control, markerInverse, tempQuat2));
    });
  }

  /** Keeps visuals out of GPU picking so that they never produce selection side-effects */
  public markNotPickable(): void {
    this.traverse((object) => {
      if ((object as Partial<THREE.Mesh>).geometry && object.userData.picking !== false) {
        object.userData.picking = false;
      }
    });
  }

  public override dispose(): void {
    this.#releaseVisuals();
    super.dispose();
  }

  #releaseVisuals(): void {
    for (const visual of this.#visuals) {
      visual.parent?.remove(visual);
      this.renderer.markerPool.release(visual);
    }
    this.#visuals = [];
    for (const group of this.#controlGroups) {
      this.remove(group);
    }
    this.#controlGroups = [];
  }

  #rebuildVisuals(): void {
    this.#releaseVisuals();
    const topic = this.userData.topic;
    for (const control of this.userData.marker.controls) {
      const group = new THREE.Group();
      this.add(group);
      this.#controlGroups.push(group);

      for (const marker of control.markers) {
        if (!hasRenderableGeometry(marker)) {
          continue;
        }
        const visual = this.renderer.markerPool.acquire(marker.type, topic, marker, undefined);
        if (marker.type === MarkerType.MESH_RESOURCE) {
          (visual as RenderableMeshResource).update(marker, undefined, true);
        }
        visual.position.set(marker.pose.position.x, marker.pose.position.y, marker.pose.position.z);
        setQuaternion(visual.quaternion, marker.pose.orientation);
        visual.visible = true;
        group.add(visual);
        this.#visuals.push(visual);
      }
    }
  }
}

function controlGroupOrientation(
  control: InteractiveMarkerControl,
  markerInverse: THREE.Quaternion,
  out: THREE.Quaternion,
): THREE.Quaternion {
  setQuaternion(out, control.orientation);
  if (control.independent_marker_orientation) {
    // The visuals keep the orientation of the parent frame while the marker rotates
    return out.copy(markerInverse);
  }
  if (control.orientation_mode === OrientationMode.FIXED) {
    // The control's orientation is expressed in the parent frame instead of the marker's frame
    return out.premultiply(markerInverse);
  }
  return out;
}
