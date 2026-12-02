// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { AUTO_URDF } from "./settings";
import { NO_URDF_MESSAGE, resolveUrdfTarget, UrdfCandidate } from "./targets";

const topicUrdf: UrdfCandidate = {
  id: "/robot_description",
  kind: "topic",
  order: 0,
  visible: true,
};
const paramUrdf: UrdfCandidate = {
  id: "param:/robot_description",
  kind: "topic",
  order: 1,
  visible: true,
};
const layer = (id: string, order: number, options: { visible?: boolean } = {}): UrdfCandidate => ({
  id,
  kind: "custom",
  order,
  visible: options.visible ?? true,
});

describe("resolveUrdfTarget (auto)", () => {
  it("reports an error when nothing is loaded", () => {
    expect(resolveUrdfTarget([], AUTO_URDF)).toEqual({ error: NO_URDF_MESSAGE });
  });

  it("reports an error when every loaded URDF is hidden", () => {
    const hidden = [{ ...topicUrdf, visible: false }, layer("a", 1, { visible: false })];
    expect(resolveUrdfTarget(hidden, AUTO_URDF)).toEqual({ error: NO_URDF_MESSAGE });
  });

  it("prefers the topic-based URDF over custom layers", () => {
    expect(resolveUrdfTarget([layer("a", 1), topicUrdf], AUTO_URDF)).toEqual({
      id: "/robot_description",
    });
  });

  it("prefers /robot_description over the parameter-based URDF", () => {
    expect(resolveUrdfTarget([paramUrdf, topicUrdf], AUTO_URDF)).toEqual({
      id: "/robot_description",
    });
  });

  it("skips hidden instances", () => {
    const candidates = [{ ...topicUrdf, visible: false }, paramUrdf, layer("a", 1)];
    expect(resolveUrdfTarget(candidates, AUTO_URDF)).toEqual({ id: "param:/robot_description" });
  });

  it("falls back to custom layers in layer order", () => {
    const candidates = [
      layer("late", 5),
      layer("early", 2),
      layer("hidden", 1, { visible: false }),
    ];
    expect(resolveUrdfTarget(candidates, AUTO_URDF)).toEqual({ id: "early" });
  });

  it("is stable for layers with the same order", () => {
    expect(resolveUrdfTarget([layer("b", 1), layer("a", 1)], AUTO_URDF)).toEqual({ id: "a" });
  });

  it("does not depend on the order of the input", () => {
    const candidates = [layer("a", 1), topicUrdf, layer("b", 2)];
    expect(resolveUrdfTarget([...candidates].reverse(), AUTO_URDF)).toEqual(
      resolveUrdfTarget(candidates, AUTO_URDF),
    );
  });
});

describe("resolveUrdfTarget (explicit)", () => {
  it("returns the chosen URDF even when a preferred one exists", () => {
    expect(resolveUrdfTarget([topicUrdf, layer("a", 1)], "a")).toEqual({ id: "a" });
  });

  it("errors when the chosen URDF is not loaded", () => {
    expect(resolveUrdfTarget([topicUrdf], "gone")).toEqual({
      error: "The selected URDF is not loaded",
    });
  });

  it("errors when the chosen URDF is hidden instead of silently using another", () => {
    expect(resolveUrdfTarget([topicUrdf, layer("a", 1, { visible: false })], "a")).toEqual({
      error: "The selected URDF is hidden",
    });
  });
});
