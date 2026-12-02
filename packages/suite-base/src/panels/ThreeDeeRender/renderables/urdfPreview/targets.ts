// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { AUTO_URDF } from "./settings";

export const NO_URDF_MESSAGE = "No URDF available to preview";

/** The properties of a loaded URDF instance that matter for choosing a preview target. */
export type UrdfCandidate = {
  id: string;
  /** Topic-based URDFs (/robot_description, parameter) are preferred over custom layers. */
  kind: "topic" | "custom";
  /** Order within the kind: layer order for custom layers. */
  order: number;
  visible: boolean;
};

export type UrdfTarget = { id: string } | { error: string };

/** Topic-based first, then by order, then by id so the result is stable. */
export function compareCandidates(a: UrdfCandidate, b: UrdfCandidate): number {
  if (a.kind !== b.kind) {
    return a.kind === "topic" ? -1 : 1;
  }
  return a.order !== b.order ? a.order - b.order : a.id.localeCompare(b.id);
}

/**
 * Picks the URDF a ghost is drawn on. "auto" takes the first visible instance, preferring the
 * topic-based one and then custom layers in layer order. An explicit choice must be loaded and
 * visible; otherwise the ghost is hidden with an error.
 */
export function resolveUrdfTarget(
  candidates: readonly UrdfCandidate[],
  choice: string,
): UrdfTarget {
  if (choice === AUTO_URDF) {
    const best = candidates.filter((candidate) => candidate.visible).sort(compareCandidates)[0];
    return best ? { id: best.id } : { error: NO_URDF_MESSAGE };
  }
  const chosen = candidates.find((candidate) => candidate.id === choice);
  if (!chosen) {
    return { error: "The selected URDF is not loaded" };
  }
  if (!chosen.visible) {
    return { error: "The selected URDF is hidden" };
  }
  return { id: chosen.id };
}
