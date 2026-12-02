// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import {
  buildPreviewTimeline,
  HOLD_SECONDS,
  isStaticTimeline,
  PreviewMessage,
  PreviewPlayback,
  previewSignature,
  sampleTimeline,
} from "./timeline";

/** A deep copy, as a re-sent message would arrive. */
function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value) ?? "null") as T;
}

function trajectory(
  names: string[],
  points: Array<{ t: number; positions: number[] }>,
  stampSec = 0,
): PreviewMessage {
  return {
    header: { stamp: { sec: stampSec, nsec: 0 } },
    joint_names: names,
    points: points.map(({ t, positions }) => ({
      positions,
      time_from_start: { sec: Math.floor(t), nsec: Math.round((t % 1) * 1e9) },
    })),
  };
}

function sample(message: PreviewMessage, time: number): Record<string, number> {
  const timeline = buildPreviewTimeline(message)!;
  const out = new Map<string, number>();
  sampleTimeline(timeline, time, out);
  return Object.fromEntries(out);
}

describe("buildPreviewTimeline", () => {
  it("returns undefined for a message without points", () => {
    expect(buildPreviewTimeline({})).toBeUndefined();
    expect(buildPreviewTimeline(trajectory(["a"], []))).toBeUndefined();
  });

  it("reads point times from time_from_start", () => {
    const timeline = buildPreviewTimeline(
      trajectory(
        ["a", "b"],
        [
          { t: 0, positions: [0, 10] },
          { t: 1.5, positions: [1, 20] },
          { t: 4, positions: [4, 50] },
        ],
      ),
    )!;
    expect(timeline.jointNames).toEqual(["a", "b"]);
    expect(timeline.times).toEqual([0, 1.5, 4]);
    expect(timeline.duration).toBe(4);
    expect(timeline.values).toEqual([
      [0, 10],
      [1, 20],
      [4, 50],
    ]);
  });

  it("accepts durations as {sec, nsec} or {sec, nanosec}", () => {
    const timeline = buildPreviewTimeline({
      joint_names: ["a"],
      points: [
        { positions: [0], time_from_start: { sec: 0, nanosec: 0 } },
        { positions: [1], time_from_start: { sec: 1, nanosec: 500_000_000 } },
        { positions: [2], time_from_start: { sec: 2, nsec: 250_000_000 } },
      ],
    })!;
    expect(timeline.times).toEqual([0, 1.5, 2.25]);
  });

  it("keeps a joint at its previous value when a point omits it", () => {
    const timeline = buildPreviewTimeline({
      joint_names: ["a", "b"],
      points: [
        { positions: [1, 5], time_from_start: { sec: 0, nsec: 0 } },
        { positions: [2], time_from_start: { sec: 1, nsec: 0 } },
      ],
    })!;
    expect(timeline.values).toEqual([
      [1, 5],
      [2, 5],
    ]);
  });

  it("back-fills a joint whose first points carry no value", () => {
    const timeline = buildPreviewTimeline({
      joint_names: ["a", "b"],
      points: [
        { positions: [1], time_from_start: { sec: 0, nsec: 0 } },
        { positions: [2, 7], time_from_start: { sec: 1, nsec: 0 } },
      ],
    })!;
    expect(timeline.values[0]).toEqual([1, 7]);
  });

  it("clamps non-monotonic times so time never runs backwards", () => {
    const timeline = buildPreviewTimeline(
      trajectory(
        ["a"],
        [
          { t: 2, positions: [0] },
          { t: 1, positions: [1] },
        ],
      ),
    )!;
    expect(timeline.times).toEqual([2, 2]);
  });
});

describe("sampleTimeline", () => {
  const moving = trajectory(
    ["a", "b"],
    [
      { t: 0, positions: [0, 10] },
      { t: 1, positions: [1, 20] },
      { t: 4, positions: [4, 50] },
    ],
  );

  it("interpolates linearly by time, not by index", () => {
    expect(sample(moving, 0.5)).toEqual({ a: 0.5, b: 15 });
    // Halfway through the long 1 s -> 4 s span
    expect(sample(moving, 2.5)).toEqual({ a: 2.5, b: 35 });
  });

  it("clamps outside the timeline", () => {
    expect(sample(moving, -1).a).toBe(0);
    expect(sample(moving, 99).a).toBe(4);
  });

  it("only reports the joints the message names", () => {
    expect(Object.keys(sample(moving, 1)).sort()).toEqual(["a", "b"]);
  });

  it("is static for a single point and shows that point", () => {
    const single = trajectory(["a"], [{ t: 0, positions: [2] }]);
    expect(isStaticTimeline(buildPreviewTimeline(single)!)).toBe(true);
    expect(sample(single, 0)).toEqual({ a: 2 });
    expect(sample(single, 10)).toEqual({ a: 2 });
  });

  it("shows the last point of a multi-point timeline whose points are all at time 0", () => {
    const instant = trajectory(
      ["a"],
      [
        { t: 0, positions: [1] },
        { t: 0, positions: [2] },
      ],
    );
    expect(isStaticTimeline(buildPreviewTimeline(instant)!)).toBe(true);
    expect(sample(instant, 0)).toEqual({ a: 2 });
  });
});

describe("previewSignature", () => {
  const base = trajectory(["a", "b"], [{ t: 0, positions: [1, 2] }], 100);

  it("is identical for identical (re-sent) content", () => {
    expect(previewSignature(clone(base))).toBe(previewSignature(base));
  });

  it("does not depend on whether the stamp uses nsec or nanosec", () => {
    const nanosec = clone(base);
    nanosec.header = { stamp: { sec: 100, nanosec: 0 } };
    expect(previewSignature(nanosec)).toBe(previewSignature(base));
  });

  it("changes with the stamp, joint names, point count, and first/last positions", () => {
    const sameButNewer = trajectory(["a", "b"], [{ t: 0, positions: [1, 2] }], 101);
    const subNanos = clone(base);
    subNanos.header = { stamp: { sec: 100, nsec: 5 } };
    const renamed = trajectory(["a", "c"], [{ t: 0, positions: [1, 2] }], 100);
    const moved = trajectory(["a", "b"], [{ t: 0, positions: [1, 2.5] }], 100);
    const longer = trajectory(
      ["a", "b"],
      [
        { t: 0, positions: [1, 2] },
        { t: 1, positions: [1, 2] },
      ],
      100,
    );
    const differentEnd = trajectory(
      ["a", "b"],
      [
        { t: 0, positions: [1, 2] },
        { t: 1, positions: [3, 4] },
      ],
      100,
    );
    const signatures = new Set(
      [base, sameButNewer, subNanos, renamed, moved, longer, differentEnd].map(previewSignature),
    );
    expect(signatures.size).toBe(7);
  });
});

describe("PreviewPlayback", () => {
  // 2 s trajectory: a goes 0 -> 2
  const plan = trajectory(
    ["a"],
    [
      { t: 0, positions: [0] },
      { t: 2, positions: [2] },
    ],
    1,
  );
  const out = new Map<string, number>();
  const valueAt = (
    playback: PreviewPlayback,
    nowMs: number,
    options: { speed?: number; loop?: boolean } = {},
  ) => {
    const result = playback.sample(nowMs, { speed: 1, loop: true, ...options }, out);
    return { ...result, a: out.get("a") };
  };

  it("is hidden until a message arrives and after a reset", () => {
    const playback = new PreviewPlayback();
    expect(valueAt(playback, 0)).toMatchObject({
      visible: false,
      animating: false,
    });
    playback.update(plan, 0);
    expect(valueAt(playback, 0).visible).toBe(true);
    playback.reset();
    expect(playback.hasMessage()).toBe(false);
    expect(valueAt(playback, 0).visible).toBe(false);
  });

  it("restarts only when the content changes", () => {
    const playback = new PreviewPlayback();
    expect(playback.update(plan, 0)).toBe(true);
    expect(valueAt(playback, 1000).a).toBe(1);
    // the sender re-sends the identical message: playback must keep going
    expect(playback.update(clone(plan), 1000)).toBe(false);
    expect(valueAt(playback, 1500).a).toBe(1.5);
    // a new plan (new stamp) restarts from its first point, even with identical joints
    const next = clone(plan);
    next.header = { stamp: { sec: 2, nsec: 0 } };
    expect(playback.update(next, 1500)).toBe(true);
    expect(valueAt(playback, 1500).a).toBe(0);
    expect(valueAt(playback, 2500).a).toBe(1);
  });

  it("plays, holds the final pose, then loops", () => {
    const playback = new PreviewPlayback();
    playback.update(plan, 0);
    expect(valueAt(playback, 2000)).toMatchObject({ a: 2, animating: true });
    // held at the end for HOLD_SECONDS
    expect(valueAt(playback, 2000 + (HOLD_SECONDS * 1000) / 2).a).toBe(2);
    // second cycle starts after play + hold
    expect(valueAt(playback, (2 + HOLD_SECONDS) * 1000).a).toBe(0);
    expect(valueAt(playback, (2 + HOLD_SECONDS) * 1000 + 500).a).toBe(0.5);
  });

  it("stops at the end and stops animating when not looping", () => {
    const playback = new PreviewPlayback();
    playback.update(plan, 0);
    expect(valueAt(playback, 1000, { loop: false })).toMatchObject({
      a: 1,
      animating: true,
    });
    expect(valueAt(playback, 5000, { loop: false })).toMatchObject({
      a: 2,
      animating: false,
    });
  });

  it("scales playback by the speed multiplier", () => {
    const playback = new PreviewPlayback();
    playback.update(plan, 0);
    expect(valueAt(playback, 500, { speed: 2 }).a).toBe(1);
    // at 2x the 2 s plan takes 1 s, so it is at the end after 1 s
    expect(valueAt(playback, 1000, { speed: 2, loop: false })).toMatchObject({
      a: 2,
      animating: false,
    });
  });

  it("shows the first pose and does not animate at speed 0", () => {
    const playback = new PreviewPlayback();
    playback.update(plan, 0);
    expect(valueAt(playback, 5000, { speed: 0 })).toMatchObject({
      a: 0,
      animating: false,
    });
  });

  it("never animates a static pose", () => {
    const playback = new PreviewPlayback();
    playback.update(trajectory(["a"], [{ t: 0, positions: [3] }]), 0);
    expect(valueAt(playback, 12345)).toMatchObject({
      a: 3,
      visible: true,
      animating: false,
    });
  });

  it("hides a message with no points but remembers that a message arrived", () => {
    const playback = new PreviewPlayback();
    playback.update(trajectory(["a"], []), 0);
    expect(playback.hasMessage()).toBe(true);
    expect(valueAt(playback, 0).visible).toBe(false);
  });
});

describe("PreviewPlayback.jointNames", () => {
  it("exposes the joints of the message being shown, and none before or after a reset", () => {
    const playback = new PreviewPlayback();
    expect(playback.jointNames()).toEqual([]);
    playback.update(
      {
        header: { stamp: { sec: 1, nsec: 0 } },
        joint_names: ["a1", "a2"],
        points: [{ positions: [0, 0], time_from_start: { sec: 0, nsec: 0 } }],
      },
      0,
    );
    expect(playback.jointNames()).toEqual(["a1", "a2"]);
    playback.reset();
    expect(playback.jointNames()).toEqual([]);
  });
});
