import { describe, expect, it } from "vitest";

import { computeVisibleWindowCount } from "./useProgressiveWindow";

describe("computeVisibleWindowCount", () => {
  it("caps requested count to total collection size", () => {
    expect(computeVisibleWindowCount(25, 60)).toBe(25);
    expect(computeVisibleWindowCount(400, 60)).toBe(60);
  });

  it("expands window automatically when an anchor item lies beyond current page", () => {
    expect(computeVisibleWindowCount(400, 60, 124)).toBe(125);
    expect(computeVisibleWindowCount(400, 60, -1)).toBe(60);
  });
});
