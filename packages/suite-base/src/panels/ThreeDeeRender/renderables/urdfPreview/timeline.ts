// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

/**
 * Pure logic for the URDF robot-state preview ("ghost"): turns a `trajectory_msgs/JointTrajectory`
 * message into a timeline of joint values and plays it back against a wall clock.
 *
 * Decisions worth knowing about:
 * - `time_from_start` is relative to the start of the message. One point, or a total duration of 0,
 *   is a static pose; a message without points hides the ghost.
 * - A joint the message does not name is simply absent from the sampled values, so the ghost keeps
 *   it at its zero (rest) position. Senders that want other joints held somewhere must name them.
 * - Values are raw joint values (radians for revolute/continuous, metres for prismatic).
 */

type TimeLike = { sec?: number; nsec?: number; nanosec?: number };

export type PreviewPoint = {
  positions?: ArrayLike<number>;
  time_from_start?: TimeLike;
};

/** The parts of trajectory_msgs/JointTrajectory the preview reads. Everything is optional. */
export type PreviewMessage = {
  header?: { stamp?: TimeLike };
  joint_names?: ArrayLike<string>;
  points?: ArrayLike<PreviewPoint>;
};

export type PreviewTimeline = {
  /** The joints named by the message. */
  jointNames: string[];
  /** Point times in seconds, non-decreasing. */
  times: number[];
  /** One entry per point, aligned with `jointNames`. */
  values: number[][];
  /** Time of the last point in seconds. */
  duration: number;
};

/** How long the final pose is held before a looping preview restarts, in wall-clock seconds. */
export const HOLD_SECONDS = 1;

function toSeconds(time: TimeLike | undefined): number {
  if (time == undefined) {
    return 0;
  }
  return (time.sec ?? 0) + (time.nsec ?? time.nanosec ?? 0) * 1e-9;
}

function toArray<T>(value: ArrayLike<T> | undefined): T[] {
  return value == undefined ? [] : Array.from(value);
}

/** Returns undefined when the message carries no points at all (the ghost is then hidden). */
export function buildPreviewTimeline(message: PreviewMessage): PreviewTimeline | undefined {
  const jointNames = toArray(message.joint_names);
  const points = toArray(message.points);
  if (points.length === 0) {
    return undefined;
  }

  // A joint a point gives no value for keeps its previous value.
  const current: number[] = jointNames.map(() => Number.NaN);
  const times: number[] = [];
  const values: number[][] = [];
  for (const point of points) {
    const positions = toArray(point.positions);
    for (let j = 0; j < jointNames.length; j++) {
      const value = positions[j];
      if (value != undefined && Number.isFinite(value)) {
        current[j] = value;
      }
    }
    const previous = times[times.length - 1] ?? 0;
    times.push(Math.max(previous, toSeconds(point.time_from_start)));
    values.push([...current]);
  }

  // A joint whose value is not known at the start of the timeline takes its first known value.
  for (let j = 0; j < jointNames.length; j++) {
    const firstKnown = values.find((row) => !Number.isNaN(row[j]!))?.[j];
    if (firstKnown == undefined) {
      continue;
    }
    for (const row of values) {
      if (Number.isNaN(row[j]!)) {
        row[j] = firstKnown;
      }
    }
  }

  return { jointNames, times, values, duration: times[times.length - 1]! };
}

/** A timeline with a single instant (one point, or all points at the same time) never moves. */
export function isStaticTimeline(timeline: PreviewTimeline): boolean {
  return timeline.duration === 0;
}

/**
 * Writes the joint values at `time` seconds into `out`, interpolating linearly between points by
 * `time_from_start`. For a static timeline the last point is used.
 */
export function sampleTimeline(
  timeline: PreviewTimeline,
  time: number,
  out: Map<string, number>,
): void {
  out.clear();
  const { times, values, jointNames } = timeline;
  const last = times.length - 1;
  let upper: number;
  let fraction = 0;
  let lower: number;
  if (isStaticTimeline(timeline) || time >= timeline.duration) {
    lower = upper = last;
  } else if (time <= times[0]!) {
    lower = upper = 0;
  } else {
    upper = times.findIndex((t) => t >= time);
    lower = upper - 1;
    const span = times[upper]! - times[lower]!;
    fraction = span > 0 ? (time - times[lower]!) / span : 1;
  }

  const lowerRow = values[lower]!;
  const upperRow = values[upper]!;
  for (let j = 0; j < jointNames.length; j++) {
    const a = lowerRow[j]!;
    const b = upperRow[j]!;
    if (Number.isNaN(a) || Number.isNaN(b)) {
      continue;
    }
    out.set(jointNames[j]!, a + (b - a) * fraction);
  }
}

/**
 * A string that changes whenever the displayed content changes: the header stamp, the joint names,
 * the point count, and the first and last point positions. The sender is expected to re-send an
 * identical message periodically, which must not restart playback.
 */
export function previewSignature(message: PreviewMessage): string {
  const stamp = message.header?.stamp;
  const points = toArray(message.points);
  return (
    JSON.stringify([
      stamp?.sec ?? 0,
      stamp?.nsec ?? stamp?.nanosec ?? 0,
      toArray(message.joint_names),
      points.length,
      toArray(points[0]?.positions),
      toArray(points[points.length - 1]?.positions),
    ]) ?? ""
  );
}

export type PlaybackSample = {
  /** False when there is nothing to show. */
  visible: boolean;
  /** True while the preview needs further frames. */
  animating: boolean;
};

/** Plays a timeline against a caller-supplied wall clock (milliseconds). */
export class PreviewPlayback {
  #signature: string | undefined;
  #timeline: PreviewTimeline | undefined;
  #startMs = 0;

  public hasMessage(): boolean {
    return this.#signature != undefined;
  }

  /** Returns true if the content changed and playback restarted. */
  public update(message: PreviewMessage, nowMs: number): boolean {
    const signature = previewSignature(message);
    if (signature === this.#signature) {
      return false;
    }
    this.#signature = signature;
    this.#timeline = buildPreviewTimeline(message);
    this.#startMs = nowMs;
    return true;
  }

  /** The joints named by the message currently shown. */
  public jointNames(): readonly string[] {
    return this.#timeline?.jointNames ?? [];
  }

  public reset(): void {
    this.#signature = undefined;
    this.#timeline = undefined;
  }

  /** Restarts playback of the current content without changing it. */
  public restart(nowMs: number): void {
    this.#startMs = nowMs;
  }

  public sample(
    nowMs: number,
    { speed, loop }: { speed: number; loop: boolean },
    out: Map<string, number>,
  ): PlaybackSample {
    const timeline = this.#timeline;
    if (timeline == undefined) {
      out.clear();
      return { visible: false, animating: false };
    }
    const rate = Number.isFinite(speed) ? Math.max(0, speed) : 0;
    if (isStaticTimeline(timeline) || rate === 0) {
      // A static timeline shows its last point; a paused (speed 0) one shows its first.
      sampleTimeline(timeline, 0, out);
      return { visible: true, animating: false };
    }

    const wall = Math.max(0, (nowMs - this.#startMs) / 1000);
    const playSeconds = timeline.duration / rate;
    if (loop) {
      const phase = wall % (playSeconds + HOLD_SECONDS);
      sampleTimeline(timeline, Math.min(phase, playSeconds) * rate, out);
      return { visible: true, animating: true };
    }
    sampleTimeline(timeline, Math.min(wall, playSeconds) * rate, out);
    return { visible: true, animating: wall < playSeconds };
  }
}
