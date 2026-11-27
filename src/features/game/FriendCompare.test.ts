import { describe, expect, it } from "vitest";
import { compareResults } from "./FriendCompare";

describe("compareResults", () => {
  it("ranks rounds reached first, then score", () => {
    expect(
      compareResults({ rounds: 10, score: 40 }, { rounds: 8, score: 0 }),
    ).toBe(1);
    expect(
      compareResults({ rounds: 6, score: 0 }, { rounds: 7, score: 0 }),
    ).toBe(-1);
    expect(
      compareResults({ rounds: 10, score: 72 }, { rounds: 10, score: 87 }),
    ).toBe(-1);
    expect(
      compareResults({ rounds: 10, score: 50 }, { rounds: 10, score: 50 }),
    ).toBe(0);
  });
});
