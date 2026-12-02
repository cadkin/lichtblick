// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { InteractiveMarker, InteractiveMarkerUpdate, InteractiveMarkerUpdateType } from "./types";

export type ApplyUpdateResult = {
  /** Names of markers that were added or replaced, including pose-only updates */
  changed: string[];
  /** Names of markers that were removed */
  erased: string[];
};

/**
 * Applies an `InteractiveMarkerUpdate` to the markers of a single server.
 *
 * - `KEEP_ALIVE` updates do not change anything.
 * - `UPDATE` upserts `markers`, applies `poses` to known markers and removes `erases`. Markers
 *   that are not mentioned are kept.
 *
 * `isPoseLocked` identifies markers that are currently being dragged by the user. The pose that the
 * server sends for such a marker is ignored so that the server can not fight the user's drag; all
 * other fields of the marker are still applied.
 */
export function applyInteractiveMarkerUpdate(
  markers: Map<string, InteractiveMarker>,
  update: InteractiveMarkerUpdate,
  isPoseLocked: (name: string) => boolean = () => false,
): ApplyUpdateResult {
  const result: ApplyUpdateResult = { changed: [], erased: [] };
  if (update.type !== InteractiveMarkerUpdateType.UPDATE) {
    return result;
  }

  for (const marker of update.markers) {
    const existing = markers.get(marker.name);
    if (existing && isPoseLocked(marker.name)) {
      markers.set(marker.name, { ...marker, header: existing.header, pose: existing.pose });
    } else {
      markers.set(marker.name, marker);
    }
    result.changed.push(marker.name);
  }

  for (const poseUpdate of update.poses) {
    const existing = markers.get(poseUpdate.name);
    if (!existing || isPoseLocked(poseUpdate.name)) {
      continue;
    }
    markers.set(poseUpdate.name, {
      ...existing,
      header: poseUpdate.header,
      pose: poseUpdate.pose,
    });
    result.changed.push(poseUpdate.name);
  }

  for (const name of update.erases) {
    if (markers.delete(name)) {
      result.erased.push(name);
    }
  }

  return result;
}
