// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { AUTO_URDF, DEFAULT_GHOST_SETTINGS, resolveGhostSettings } from "./settings";

describe("resolveGhostSettings", () => {
  it("returns the defaults for a topic without config", () => {
    expect(resolveGhostSettings(undefined)).toEqual(DEFAULT_GHOST_SETTINGS);
    expect(DEFAULT_GHOST_SETTINGS).toMatchObject({
      visible: false,
      speed: 1,
      loop: true,
      urdf: AUTO_URDF,
    });
  });

  it("fills in only the missing keys of a partial config", () => {
    expect(resolveGhostSettings({ visible: true, color: "#00ff0080" })).toEqual({
      ...DEFAULT_GHOST_SETTINGS,
      visible: true,
      color: "#00ff0080",
    });
  });

  it("keeps explicit false/zero values", () => {
    const resolved = resolveGhostSettings({ loop: false, speed: 0 });
    expect(resolved.loop).toBe(false);
    expect(resolved.speed).toBe(0);
  });

  it("rejects invalid speeds", () => {
    expect(resolveGhostSettings({ speed: -1 }).speed).toBe(1);
    expect(resolveGhostSettings({ speed: Number.NaN }).speed).toBe(1);
  });

  it("keeps a chosen URDF id and falls back to auto for an empty one", () => {
    expect(resolveGhostSettings({ urdf: "layer-1" }).urdf).toBe("layer-1");
    expect(resolveGhostSettings({ urdf: "" }).urdf).toBe(AUTO_URDF);
  });

  it("gives two topics independent settings", () => {
    const a = resolveGhostSettings({ color: "#111111ff", visible: true });
    const b = resolveGhostSettings({ color: "#222222ff" });
    expect(a.color).not.toBe(b.color);
    expect(a.visible).toBe(true);
    expect(b.visible).toBe(false);
  });
});
