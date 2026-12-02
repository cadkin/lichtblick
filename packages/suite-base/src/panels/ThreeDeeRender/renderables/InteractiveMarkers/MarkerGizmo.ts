// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import * as THREE from "three";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";

import type { AxisFlags, HandleMode, HandleSpace } from "./controlHandles";
import type { ProxyPose } from "./proxyPose";

export type MarkerGizmoCallbacks = {
  onDragStart: (gizmo: MarkerGizmo) => void;
  onDragEnd: (gizmo: MarkerGizmo) => void;
  onObjectChange: (gizmo: MarkerGizmo) => void;
  onChange: () => void;
};

/**
 * One three.js `TransformControls` (either translate or rotate handles) attached to an invisible
 * proxy object. See `proxyPose.ts` for why a proxy is used instead of the marker itself.
 */
export class MarkerGizmo {
  public readonly mode: HandleMode;
  /** The orientation space that the proxy is laid out for */
  public space: HandleSpace;
  public readonly proxy = new THREE.Object3D();
  public readonly controls: TransformControls;
  readonly #parent: THREE.Object3D;
  readonly #callbacks: MarkerGizmoCallbacks;

  public constructor(
    mode: HandleMode,
    space: HandleSpace,
    camera: THREE.Camera,
    domElement: HTMLElement,
    parent: THREE.Object3D,
    callbacks: MarkerGizmoCallbacks,
  ) {
    this.mode = mode;
    this.space = space;
    this.#parent = parent;
    this.#callbacks = callbacks;

    this.controls = new TransformControls(camera, domElement);
    this.controls.setMode(mode);
    // The proxy's axes already encode the orientation mode, so the handles always follow them
    this.controls.setSpace("local");
    this.controls.attach(this.proxy);
    this.controls.traverse((object) => {
      object.userData.picking = false;
    });

    this.controls.addEventListener("dragging-changed", this.#onDraggingChanged);
    this.controls.addEventListener("objectChange", this.#onObjectChange);
    this.controls.addEventListener("change", this.#onChange);

    parent.add(this.proxy);
    parent.add(this.controls);
  }

  /** True while the pointer hovers one of this gizmo's handles */
  public isHovered(): boolean {
    return this.controls.axis != undefined;
  }

  /** The TransformControls handle name that is currently grabbed or hovered, e.g. "X" or "XY" */
  public getActiveHandle(): string {
    return this.controls.axis ?? "";
  }

  public show(): void {
    if (this.controls.object == undefined) {
      this.controls.attach(this.proxy);
    }
  }

  /** Detaching also resets any hover state of the handles */
  public hide(): void {
    if (this.controls.object != undefined) {
      this.controls.detach();
    }
  }

  public setAxes(axes: AxisFlags): void {
    this.controls.showX = axes.x;
    this.controls.showY = axes.y;
    this.controls.showZ = axes.z;
  }

  public setProxyPose(pose: ProxyPose): void {
    this.proxy.position.copy(pose.position);
    this.proxy.quaternion.copy(pose.quaternion);
  }

  public dispose(): void {
    this.controls.removeEventListener("dragging-changed", this.#onDraggingChanged);
    this.controls.removeEventListener("objectChange", this.#onObjectChange);
    this.controls.removeEventListener("change", this.#onChange);
    this.controls.detach();
    this.controls.dispose();
    this.#parent.remove(this.controls);
    this.#parent.remove(this.proxy);
  }

  readonly #onDraggingChanged = (event: { value: unknown }): void => {
    if (event.value === true) {
      this.#callbacks.onDragStart(this);
    } else {
      this.#callbacks.onDragEnd(this);
    }
  };

  readonly #onObjectChange = (): void => {
    this.#callbacks.onObjectChange(this);
  };

  readonly #onChange = (): void => {
    this.#callbacks.onChange();
  };
}
