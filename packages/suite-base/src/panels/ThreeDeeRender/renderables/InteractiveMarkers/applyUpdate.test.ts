// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { applyInteractiveMarkerUpdate } from "./applyUpdate";
import { InteractiveMarker, InteractiveMarkerUpdate, InteractiveMarkerUpdateType } from "./types";

function makeMarker(name: string, x = 0, frameId = "base"): InteractiveMarker {
  return {
    header: { frame_id: frameId, stamp: { sec: 0, nsec: 0 } },
    pose: { position: { x, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } },
    name,
    description: "",
    scale: 1,
    controls: [],
  };
}

function makeUpdate(overrides: Partial<InteractiveMarkerUpdate>): InteractiveMarkerUpdate {
  return {
    server_id: "server",
    seq_num: 0,
    type: InteractiveMarkerUpdateType.UPDATE,
    markers: [],
    poses: [],
    erases: [],
    ...overrides,
  };
}

describe("applyInteractiveMarkerUpdate", () => {
  it("adds and replaces markers while keeping markers that are not mentioned", () => {
    const markers = new Map<string, InteractiveMarker>();
    applyInteractiveMarkerUpdate(
      markers,
      makeUpdate({ markers: [makeMarker("a", 1), makeMarker("b", 2)] }),
    );
    const result = applyInteractiveMarkerUpdate(
      markers,
      makeUpdate({ markers: [makeMarker("a", 5)] }),
    );

    expect(result.changed).toEqual(["a"]);
    expect(markers.get("a")?.pose.position.x).toBe(5);
    expect(markers.get("b")?.pose.position.x).toBe(2);
  });

  it("applies pose updates to known markers and ignores unknown ones", () => {
    const markers = new Map([["a", makeMarker("a", 1)]]);
    const newHeader = { frame_id: "world", stamp: { sec: 1, nsec: 0 } };
    const pose = { position: { x: 9, y: 8, z: 7 }, orientation: { x: 0, y: 0, z: 1, w: 0 } };

    const result = applyInteractiveMarkerUpdate(
      markers,
      makeUpdate({
        poses: [
          { name: "a", header: newHeader, pose },
          { name: "missing", header: newHeader, pose },
        ],
      }),
    );

    expect(result.changed).toEqual(["a"]);
    expect(markers.get("a")).toMatchObject({ header: newHeader, pose, name: "a" });
    expect(markers.has("missing")).toBe(false);
  });

  it("erases markers and reports only the ones that existed", () => {
    const markers = new Map([
      ["a", makeMarker("a")],
      ["b", makeMarker("b")],
    ]);
    const result = applyInteractiveMarkerUpdate(markers, makeUpdate({ erases: ["a", "nope"] }));

    expect(result.erased).toEqual(["a"]);
    expect([...markers.keys()]).toEqual(["b"]);
  });

  it("does nothing for KEEP_ALIVE updates", () => {
    const markers = new Map([["a", makeMarker("a", 1)]]);
    const result = applyInteractiveMarkerUpdate(
      markers,
      makeUpdate({
        type: InteractiveMarkerUpdateType.KEEP_ALIVE,
        markers: [makeMarker("a", 7)],
        erases: ["a"],
      }),
    );

    expect(result).toEqual({ changed: [], erased: [] });
    expect(markers.get("a")?.pose.position.x).toBe(1);
  });

  it("ignores the server's pose for a marker that is being dragged but applies its other fields", () => {
    const markers = new Map([["a", makeMarker("a", 1, "base")]]);
    const isLocked = (name: string) => name === "a";

    applyInteractiveMarkerUpdate(
      markers,
      makeUpdate({
        markers: [{ ...makeMarker("a", 99, "other"), description: "new" }],
        poses: [
          {
            name: "a",
            header: makeMarker("a").header,
            pose: makeMarker("a", 55).pose,
          },
        ],
      }),
      isLocked,
    );

    const marker = markers.get("a");
    expect(marker?.pose.position.x).toBe(1);
    expect(marker?.header.frame_id).toBe("base");
    expect(marker?.description).toBe("new");
  });

  it("still erases a marker that is being dragged", () => {
    const markers = new Map([["a", makeMarker("a")]]);
    const result = applyInteractiveMarkerUpdate(markers, makeUpdate({ erases: ["a"] }), () => true);
    expect(result.erased).toEqual(["a"]);
  });
});
