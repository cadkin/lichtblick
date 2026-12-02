// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { FeedbackThrottle } from "./FeedbackThrottle";

describe("FeedbackThrottle", () => {
  it("sends the first update immediately and then at most one per interval", () => {
    let now = 1000;
    const throttle = new FeedbackThrottle(100, () => now);

    expect(throttle.offer()).toBe(true);
    now += 10;
    expect(throttle.offer()).toBe(false);
    now += 50;
    expect(throttle.offer()).toBe(false);
    now += 40;
    expect(throttle.offer()).toBe(true);
    now += 99;
    expect(throttle.offer()).toBe(false);
  });

  it("reports whether an update was suppressed since the last one that was sent", () => {
    let now = 0;
    const throttle = new FeedbackThrottle(100, () => now);

    expect(throttle.takePending()).toBe(false);
    throttle.offer();
    expect(throttle.takePending()).toBe(false);

    now += 1;
    throttle.offer();
    expect(throttle.takePending()).toBe(true);
    expect(throttle.takePending()).toBe(false);
  });

  it("clears the pending state when an update is sent", () => {
    let now = 0;
    const throttle = new FeedbackThrottle(100, () => now);

    throttle.offer();
    now += 1;
    throttle.offer();
    now += 200;
    expect(throttle.offer()).toBe(true);
    expect(throttle.takePending()).toBe(false);
  });

  it("starts over after a reset", () => {
    let now = 0;
    const throttle = new FeedbackThrottle(100, () => now);

    throttle.offer();
    now += 1;
    throttle.offer();
    throttle.reset();

    expect(throttle.takePending()).toBe(false);
    expect(throttle.offer()).toBe(true);
  });
});
