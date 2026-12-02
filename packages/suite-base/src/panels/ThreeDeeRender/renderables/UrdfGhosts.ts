// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { mat4 } from "gl-matrix";

import type { UrdfJoint, UrdfRobot } from "@lichtblick/den/urdf";
import { SettingsTreeAction } from "@lichtblick/suite";
import { makeRgba, stringToRgba } from "@lichtblick/suite-base/panels/ThreeDeeRender/color";

import { createRenderable, Urdfs, UrdfSource } from "./Urdfs";
import { missingTransformMessage, MISSING_TRANSFORM } from "./transforms";
import type { AnyRendererSubscription, IRenderer } from "../IRenderer";
import { BaseUserData, Renderable } from "../Renderable";
import { PartialMessageEvent, SceneExtension, onlyLastByTopicMessage } from "../SceneExtension";
import { SettingsTreeEntry } from "../SettingsManager";
import { JOINT_TRAJECTORY_DATATYPES } from "../ros";
import { makePose } from "../transforms";
import { updatePose } from "../updatePose";
import {
  computeLinkPoses,
  linksMovedByJoints,
  matrixToPose,
  poseToMatrix,
} from "./urdfPreview/kinematics";
import { AUTO_URDF, GhostTopicSettings, resolveGhostSettings } from "./urdfPreview/settings";
import { compareCandidates, resolveUrdfTarget, UrdfCandidate } from "./urdfPreview/targets";
import { PreviewPlayback } from "./urdfPreview/timeline";
import { selectVisuals } from "./urdfPreview/visuals";

const NO_URDF_ERR = "NoUrdfForGhost";

const tempMatrix = mat4.create();

type GhostChild = {
  renderable: Renderable;
  /** The URDF link this mesh belongs to. */
  link: string;
  /** Root link of that link's kinematic tree; the mesh is placed relative to this real frame. */
  root: string;
  /** The visual's origin relative to its link. */
  visualOrigin: mat4;
};

type GhostBuild = {
  /** What the current meshes were built from; any change rebuilds only the ghost meshes. */
  robot: UrdfRobot;
  urdfId: string;
  color: string;
  displayMode: UrdfSource["displayMode"];
  links: string[];
  joints: UrdfJoint[];
};

type GhostUserData = BaseUserData & {
  playback: PreviewPlayback;
  values: Map<string, number>;
  children: GhostChild[];
  built: GhostBuild | undefined;
  /** The links drawn for the joints the current message names; recomputed when they change. */
  drawn: { key: string; built: GhostBuild; links: Set<string> } | undefined;
};

class GhostRenderable extends Renderable<GhostUserData> {
  public clearChildren(): void {
    for (const child of this.userData.children) {
      this.remove(child.renderable);
      child.renderable.dispose();
    }
    this.userData.children = [];
    this.userData.built = undefined;
  }

  public override dispose(): void {
    this.clearChildren();
    super.dispose();
  }
}

/**
 * Draws a translucent copy ("ghost") of a loaded URDF posed by a `trajectory_msgs/JointTrajectory`
 * topic, e.g. the goal or planned motion from a motion planning UI. Every such topic gets its own
 * node in the Topics settings and its own independent ghost.
 *
 * Joint values only live in the playback state here. The ghost meshes are placed with forward
 * kinematics relative to the target URDF's real root frame, so the transform tree, the real robot
 * and the saved config are never touched while it plays.
 */
export class UrdfGhosts extends SceneExtension<GhostRenderable> {
  public static extensionId = "foxglove.UrdfGhosts";
  #sourceListSignature = "";

  public constructor(renderer: IRenderer, name: string = UrdfGhosts.extensionId) {
    super(name, renderer);
  }

  public override getSubscriptions(): readonly AnyRendererSubscription[] {
    return [
      {
        type: "schema",
        schemaNames: JOINT_TRAJECTORY_DATATYPES,
        subscription: {
          shouldSubscribe: this.#shouldSubscribe,
          handler: this.#handleJointTrajectory,
          filterQueue: onlyLastByTopicMessage,
        },
      },
    ];
  }

  public override settingsNodes(): SettingsTreeEntry[] {
    const sources = this.#sources().sort(compareSources);
    const entries: SettingsTreeEntry[] = [];
    for (const topic of this.renderer.topics ?? []) {
      if (!JOINT_TRAJECTORY_DATATYPES.has(topic.schemaName)) {
        continue;
      }
      const settings = this.#settingsFor(topic.name);
      entries.push({
        path: ["topics", topic.name],
        node: {
          label: topic.name,
          icon: "PrecisionManufacturing",
          visible: settings.visible,
          handler: this.handleSettingsAction,
          fields: {
            color: { label: "Color", input: "rgba", value: settings.color },
            speed: {
              label: "Speed",
              input: "number",
              help: "Playback speed multiplier",
              value: settings.speed,
              min: 0,
              max: 100,
              step: 0.25,
              precision: 2,
            },
            loop: { label: "Loop", input: "boolean", value: settings.loop },
            urdf: {
              label: "URDF",
              input: "select",
              help: "The URDF the ghost is drawn from. Auto uses the first visible URDF, preferring /robot_description.",
              value: settings.urdf,
              options: [
                { label: "Auto", value: AUTO_URDF },
                ...sources.map((source) => ({ label: source.label, value: source.instanceId })),
              ],
            },
          },
        },
      });
    }
    return entries;
  }

  public override handleSettingsAction = (action: SettingsTreeAction): void => {
    const path = action.payload.path;
    if (action.action !== "update" || path.length !== 3) {
      return;
    }
    this.saveSetting(path, action.payload.value);
    this.renderer.queueAnimationFrame();
  };

  public override startFrame(
    currentTime: bigint,
    renderFrameId: string,
    fixedFrameId: string,
  ): void {
    const sources = this.#sources();
    this.#syncSourceList(sources);

    // A ghost exists for every visible trajectory topic, even before its first message, so that a
    // missing URDF is reported right away.
    for (const topic of this.renderer.topics ?? []) {
      if (
        JOINT_TRAJECTORY_DATATYPES.has(topic.schemaName) &&
        this.#settingsFor(topic.name).visible
      ) {
        this.#getOrCreateGhost(topic.name);
      }
    }

    const now = performance.now();
    for (const [topic, ghost] of this.renderables) {
      this.#updateGhost(ghost, topic, sources, now, currentTime, renderFrameId, fixedFrameId);
    }
  }

  #shouldSubscribe = (topic: string): boolean => this.#settingsFor(topic).visible;

  #handleJointTrajectory = (messageEvent: PartialMessageEvent<Record<string, unknown>>): void => {
    const ghost = this.#getOrCreateGhost(messageEvent.topic);
    ghost.userData.playback.update(messageEvent.message, performance.now());
    this.renderer.queueAnimationFrame();
  };

  #settingsFor(topic: string): GhostTopicSettings {
    return resolveGhostSettings(this.renderer.config.topics[topic]);
  }

  #sources(): UrdfSource[] {
    const urdfs = this.renderer.sceneExtensions.get(Urdfs.extensionId);
    return urdfs instanceof Urdfs ? urdfs.getUrdfSources() : [];
  }

  /** Refreshes the URDF choices in the settings tree when URDFs appear, disappear or rename. */
  #syncSourceList(sources: readonly UrdfSource[]): void {
    const signature =
      JSON.stringify(sources.map((source) => [source.instanceId, source.label]).sort()) ?? "";
    if (signature !== this.#sourceListSignature) {
      this.#sourceListSignature = signature;
      this.updateSettingsTree();
    }
  }

  #getOrCreateGhost(topic: string): GhostRenderable {
    let ghost = this.renderables.get(topic);
    if (!ghost) {
      ghost = new GhostRenderable(topic, this.renderer, {
        receiveTime: 0n,
        messageTime: 0n,
        frameId: "",
        pose: makePose(),
        settingsPath: ["topics", topic],
        settings: { visible: false },
        topic,
        playback: new PreviewPlayback(),
        values: new Map(),
        children: [],
        built: undefined,
        drawn: undefined,
      });
      this.add(ghost);
      this.renderables.set(topic, ghost);
    }
    return ghost;
  }

  #updateGhost(
    ghost: GhostRenderable,
    topic: string,
    sources: readonly UrdfSource[],
    now: number,
    currentTime: bigint,
    renderFrameId: string,
    fixedFrameId: string,
  ): void {
    const errors = this.renderer.settings.errors;
    const path = ghost.userData.settingsPath;
    const settings = this.#settingsFor(topic);
    ghost.userData.settings = { visible: settings.visible };

    if (!settings.visible) {
      ghost.visible = false;
      errors.clearPath(path);
      return;
    }

    const target = resolveUrdfTarget(sources.map(toCandidate), settings.urdf);
    const source = "id" in target ? sources.find((s) => s.instanceId === target.id) : undefined;
    if (!source) {
      ghost.visible = false;
      errors.add(path, NO_URDF_ERR, "error" in target ? target.error : "No URDF available");
      return;
    }
    errors.remove(path, NO_URDF_ERR);

    this.#ensureBuilt(ghost, source, settings.color);
    const built = ghost.userData.built;
    if (!built) {
      ghost.visible = false;
      return;
    }

    const sample = ghost.userData.playback.sample(
      now,
      { speed: settings.speed, loop: settings.loop },
      ghost.userData.values,
    );
    ghost.visible = sample.visible;
    if (!sample.visible) {
      return;
    }

    // Only the links that move with a joint named in the message are drawn, so a message for one
    // planning group highlights just that robot in a shared URDF.
    const jointNames = ghost.userData.playback.jointNames();
    const drawnKey = jointNames.join("\n");
    let drawn = ghost.userData.drawn;
    if (drawn?.key !== drawnKey || drawn.built !== built) {
      drawn = {
        key: drawnKey,
        built,
        links: linksMovedByJoints(built.joints, new Set(jointNames)),
      };
      ghost.userData.drawn = drawn;
    }

    const poses = computeLinkPoses(built.links, built.joints, ghost.userData.values);
    let hasTfError = false;
    for (const child of ghost.userData.children) {
      const linkPose = drawn.links.has(child.link) ? poses.get(child.link) : undefined;
      if (!linkPose) {
        child.renderable.visible = false;
        continue;
      }
      mat4.multiply(tempMatrix, linkPose.matrix, child.visualOrigin);
      child.renderable.userData.pose = matrixToPose(tempMatrix);
      const updated = updatePose(
        child.renderable,
        this.renderer.transformTree,
        renderFrameId,
        fixedFrameId,
        child.root,
        currentTime,
        currentTime,
      );
      if (!updated) {
        hasTfError = true;
        errors.add(
          path,
          MISSING_TRANSFORM,
          missingTransformMessage(renderFrameId, fixedFrameId, child.root),
        );
      }
    }
    if (!hasTfError) {
      errors.remove(path, MISSING_TRANSFORM);
    }

    if (sample.animating) {
      this.renderer.queueAnimationFrame();
    }
  }

  /**
   * Rebuilds the ghost meshes if their inputs changed: the target URDF's parsed robot (it was
   * reloaded), which URDF is targeted, the colour or the display mode. The real robot is never
   * touched: the parsed robot is read from the Urdfs extension, not reloaded.
   */
  #ensureBuilt(ghost: GhostRenderable, source: UrdfSource, color: string): void {
    const built = ghost.userData.built;
    if (
      built?.robot === source.robot &&
      built.urdfId === source.instanceId &&
      built.color === color &&
      built.displayMode === source.displayMode
    ) {
      return;
    }
    ghost.clearChildren();

    const links = Array.from(source.robot.links.values(), (link) => link.name);
    const joints = Array.from(source.robot.joints.values());
    const rootOf = computeLinkPoses(links, joints, new Map());
    const previewColor = stringToRgba(makeRgba(), color);

    for (const { link, index, visual } of selectVisuals(source.robot, source.displayMode)) {
      const root = rootOf.get(link)?.root;
      if (root == undefined) {
        continue;
      }
      const renderable = createRenderable({
        visual,
        robot: source.robot,
        id: index,
        frameId: root,
        renderer: this.renderer,
        baseUrl: source.baseUrl,
        previewColor,
        preview: true,
      });
      renderable.userData.settingsPath = ghost.userData.settingsPath;
      renderable.visible = false;
      ghost.add(renderable);
      ghost.userData.children.push({
        renderable,
        link,
        root,
        visualOrigin: poseToMatrix(visual.origin),
      });
    }

    ghost.userData.built = {
      robot: source.robot,
      urdfId: source.instanceId,
      color,
      displayMode: source.displayMode,
      links,
      joints,
    };
    this.renderer.queueAnimationFrame();
  }
}

function toCandidate(source: UrdfSource): UrdfCandidate {
  return { id: source.instanceId, kind: source.kind, order: source.order, visible: source.visible };
}

function compareSources(a: UrdfSource, b: UrdfSource): number {
  const byCandidate = compareCandidates(toCandidate(a), toCandidate(b));
  return byCandidate !== 0 ? byCandidate : a.label.localeCompare(b.label);
}
