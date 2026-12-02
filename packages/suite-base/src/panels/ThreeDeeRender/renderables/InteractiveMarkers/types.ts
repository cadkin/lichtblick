// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import type { Header, Marker, Quaternion } from "../../ros";
import type { BaseSettings } from "../../settings";
import type { Pose } from "../../transforms";

/** Values of `visualization_msgs/InteractiveMarkerUpdate.type` */
export enum InteractiveMarkerUpdateType {
  KEEP_ALIVE = 0,
  UPDATE = 1,
}

/** Values of `visualization_msgs/InteractiveMarkerControl.orientation_mode` */
export enum OrientationMode {
  INHERIT = 0,
  FIXED = 1,
  VIEW_FACING = 2,
}

/** Values of `visualization_msgs/InteractiveMarkerControl.interaction_mode` */
export enum InteractionMode {
  NONE = 0,
  MENU = 1,
  BUTTON = 2,
  MOVE_AXIS = 3,
  MOVE_PLANE = 4,
  ROTATE_AXIS = 5,
  MOVE_ROTATE = 6,
  MOVE_3D = 7,
  ROTATE_3D = 8,
  MOVE_ROTATE_3D = 9,
}

/** Values of `visualization_msgs/InteractiveMarkerFeedback.event_type` */
export enum FeedbackEventType {
  KEEP_ALIVE = 0,
  POSE_UPDATE = 1,
  MENU_SELECT = 2,
  BUTTON_CLICK = 3,
  MOUSE_DOWN = 4,
  MOUSE_UP = 5,
}

export type InteractiveMarkerControl = {
  name: string;
  orientation: Quaternion;
  orientation_mode: number;
  interaction_mode: number;
  always_visible: boolean;
  markers: Marker[];
  independent_marker_orientation: boolean;
  description: string;
};

export type InteractiveMarker = {
  header: Header;
  pose: Pose;
  name: string;
  description: string;
  scale: number;
  controls: InteractiveMarkerControl[];
};

export type InteractiveMarkerPose = {
  header: Header;
  pose: Pose;
  name: string;
};

export type InteractiveMarkerUpdate = {
  server_id: string;
  seq_num: bigint | number;
  type: number;
  markers: InteractiveMarker[];
  poses: InteractiveMarkerPose[];
  erases: string[];
};

export type InteractiveMarkerFeedback = {
  header: Header;
  client_id: string;
  marker_name: string;
  control_name: string;
  event_type: number;
  pose: Pose;
  menu_entry_id: number;
  mouse_point: { x: number; y: number; z: number };
  mouse_point_valid: boolean;
};

export type LayerSettingsInteractiveMarkers = BaseSettings & {
  /** Multiplier applied to the gizmo size requested by each interactive marker */
  gizmoScale: number;
};
