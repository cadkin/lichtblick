// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

/** Value of the URDF setting that picks the target URDF automatically. */
export const AUTO_URDF = "auto";

/** Persisted under `topics.<topicName>` in the panel config, one entry per ghost topic. */
export type GhostTopicSettings = {
  visible: boolean;
  /** Ghost colour, `#rrggbbaa`. */
  color: string;
  /** Playback speed multiplier. */
  speed: number;
  loop: boolean;
  /** `AUTO_URDF`, or the instance id of a loaded URDF. */
  urdf: string;
};

export const DEFAULT_GHOST_SETTINGS: GhostTopicSettings = {
  visible: false,
  color: "#ff990080",
  speed: 1,
  loop: true,
  urdf: AUTO_URDF,
};

/** Fills in defaults for a (possibly missing or partial) persisted topic config. */
export function resolveGhostSettings(
  persisted: Partial<GhostTopicSettings> | undefined,
): GhostTopicSettings {
  const speed = persisted?.speed;
  const urdf = persisted?.urdf;
  return {
    visible: persisted?.visible ?? DEFAULT_GHOST_SETTINGS.visible,
    color: persisted?.color ?? DEFAULT_GHOST_SETTINGS.color,
    speed:
      typeof speed === "number" && Number.isFinite(speed) && speed >= 0
        ? speed
        : DEFAULT_GHOST_SETTINGS.speed,
    loop: persisted?.loop ?? DEFAULT_GHOST_SETTINGS.loop,
    urdf: typeof urdf === "string" && urdf !== "" ? urdf : AUTO_URDF,
  };
}
