// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import type { PartialMessage } from "../../SceneExtension";
import { normalizeHeader, normalizePose, normalizeQuaternion } from "../../normalizeMessages";
import { normalizeMarker } from "../Markers";
import type { InteractiveMarker, InteractiveMarkerControl, InteractiveMarkerUpdate } from "./types";

function normalizeControl(
  control: PartialMessage<InteractiveMarkerControl> | undefined,
): InteractiveMarkerControl {
  return {
    name: control?.name ?? "",
    orientation: normalizeQuaternion(control?.orientation),
    orientation_mode: control?.orientation_mode ?? 0,
    interaction_mode: control?.interaction_mode ?? 0,
    always_visible: control?.always_visible ?? false,
    markers: (control?.markers ?? []).map((marker) => normalizeMarker(marker ?? {})),
    independent_marker_orientation: control?.independent_marker_orientation ?? false,
    description: control?.description ?? "",
  };
}

function normalizeInteractiveMarker(
  marker: PartialMessage<InteractiveMarker> | undefined,
): InteractiveMarker {
  return {
    header: normalizeHeader(marker?.header),
    pose: normalizePose(marker?.pose),
    name: marker?.name ?? "",
    description: marker?.description ?? "",
    // A scale of zero is treated as "unspecified" by rviz, which then uses a scale of one.
    scale: marker?.scale != undefined && marker.scale > 0 ? marker.scale : 1,
    controls: (marker?.controls ?? []).map(normalizeControl),
  };
}

export function normalizeInteractiveMarkerUpdate(
  update: PartialMessage<InteractiveMarkerUpdate> | undefined,
): InteractiveMarkerUpdate {
  return {
    server_id: update?.server_id ?? "",
    seq_num: update?.seq_num ?? 0,
    type: update?.type ?? 0,
    markers: (update?.markers ?? []).map(normalizeInteractiveMarker),
    poses: (update?.poses ?? []).map((pose) => ({
      header: normalizeHeader(pose?.header),
      pose: normalizePose(pose?.pose),
      name: pose?.name ?? "",
    })),
    erases: (update?.erases ?? []).filter((name): name is string => name != undefined),
  };
}
