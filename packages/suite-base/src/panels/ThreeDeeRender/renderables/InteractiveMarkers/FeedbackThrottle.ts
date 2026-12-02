// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

/**
 * Rate limiter for POSE_UPDATE feedback during a drag. The first update of a drag is always sent;
 * after that at most one update is sent per `intervalMs`. Suppressed updates are remembered so the
 * caller can send the final pose when the drag ends.
 */
export class FeedbackThrottle {
  readonly #intervalMs: number;
  readonly #now: () => number;
  #lastSent: number | undefined;
  #suppressed = false;

  public constructor(intervalMs: number, now: () => number = () => performance.now()) {
    this.#intervalMs = intervalMs;
    this.#now = now;
  }

  public reset(): void {
    this.#lastSent = undefined;
    this.#suppressed = false;
  }

  /** Returns true if an update should be sent now. Otherwise the update is remembered as pending. */
  public offer(): boolean {
    const now = this.#now();
    if (this.#lastSent == undefined || now - this.#lastSent >= this.#intervalMs) {
      this.#lastSent = now;
      this.#suppressed = false;
      return true;
    }
    this.#suppressed = true;
    return false;
  }

  /** Returns true if an update was suppressed since the last one that was sent, and clears that. */
  public takePending(): boolean {
    const pending = this.#suppressed;
    this.#suppressed = false;
    return pending;
  }
}
