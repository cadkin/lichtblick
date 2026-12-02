// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/
import { MessageDefinition } from "@lichtblick/message-definition";
import { ros1, ros2galactic } from "@lichtblick/rosmsg-msgs-common";
import { fromDate } from "@lichtblick/rostime";
import { Point, makeCovarianceArray } from "@lichtblick/suite-base/util/geometry";

import { Pose } from "./transforms/geometry";

export const PublishRos1Datatypes = new Map<string, MessageDefinition>(
  (
    [
      "geometry_msgs/Point",
      "geometry_msgs/PointStamped",
      "geometry_msgs/Pose",
      "geometry_msgs/PoseStamped",
      "geometry_msgs/PoseWithCovariance",
      "geometry_msgs/PoseWithCovarianceStamped",
      "geometry_msgs/Quaternion",
      "std_msgs/Header",
    ] as Array<keyof typeof ros1>
  ).map((type) => [type, ros1[type]]),
);

export const PublishRos2Datatypes = new Map<string, MessageDefinition>(
  (
    [
      "geometry_msgs/Point",
      "geometry_msgs/PointStamped",
      "geometry_msgs/Pose",
      "geometry_msgs/PoseStamped",
      "geometry_msgs/PoseWithCovariance",
      "geometry_msgs/PoseWithCovarianceStamped",
      "geometry_msgs/Quaternion",
      "std_msgs/Header",
    ] as Array<keyof typeof ros2galactic>
  ).map((type) => [type, ros2galactic[type]]),
);

export const INTERACTIVE_MARKER_FEEDBACK_ROS1_SCHEMA =
  "visualization_msgs/InteractiveMarkerFeedback";
export const INTERACTIVE_MARKER_FEEDBACK_ROS2_SCHEMA =
  "visualization_msgs/msg/InteractiveMarkerFeedback";

// The message layout of InteractiveMarkerFeedback is identical in ROS 1 and ROS 2, but only the
// ROS 2 definitions are bundled, so they are used for both. Nested types are looked up by their
// ROS 1 style names, the ROS 2 schema name is an alias for the root type in the ROS 2 map.
const interactiveMarkerFeedback = ros2galactic["visualization_msgs/InteractiveMarkerFeedback"];
PublishRos1Datatypes.set(INTERACTIVE_MARKER_FEEDBACK_ROS1_SCHEMA, interactiveMarkerFeedback);
PublishRos2Datatypes.set(INTERACTIVE_MARKER_FEEDBACK_ROS2_SCHEMA, interactiveMarkerFeedback);

export function makePointMessage(point: Point, frameId: string): unknown {
  const time = fromDate(new Date());
  return {
    // seq is omitted since it is not present in ros2
    header: { stamp: time, frame_id: frameId },
    point: { x: point.x, y: point.y, z: 0 },
  };
}

export function makePoseMessage(pose: Pose, frameId: string): unknown {
  const time = fromDate(new Date());
  return {
    // seq is omitted since it is not present in ros2
    header: { stamp: time, frame_id: frameId },
    pose,
  };
}

export function makePoseEstimateMessage(
  pose: Pose,
  frameId: string,
  xDev: number,
  yDev: number,
  thetaDev: number,
): unknown {
  const time = fromDate(new Date());
  return {
    // seq is omitted since it is not present in ros2
    header: { stamp: time, frame_id: frameId },
    pose: {
      covariance: makeCovarianceArray(xDev, yDev, thetaDev),
      pose,
    },
  };
}
