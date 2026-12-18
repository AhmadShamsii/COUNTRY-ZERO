import { describe, expect, it } from "vitest";
import {
  byLetter,
  COUNTRIES,
  LETTERS,
  letterPage,
  lettersIndexPage,
} from "../../pages-lib/letters";
import { asianCupPage, ASIAN_CUP_2027 } from "../../pages-lib/events";

describe("countries by first letter", () => {
  it("covers all 195 countries exactly once", () => {
    expect(COUNTRIES).toHaveLength(195);
    expect(LETTERS.reduce((n, l) => n + byLetter(l).length, 0)).toBe(195);
  });
  it("files searched names under the letter people expect", () => {
    expect(byLetter("p").map((c) => c.name)).toContain("Palestine");
    expect(byLetter("v").map((c) => c.name)).toContain("Vatican City");
    expect(byLetter("b").map((c) => c.name)).toContain("Bahamas");
  });
  it("answers empty letters too", () => {
    expect(letterPage("x")).toContain("No country in the world starts with X");
    expect(lettersIndexPage()).toContain("no country starts with W or X");
  });
});

describe("Asian Cup 2027 page", () => {
  it("lists 24 known countries in 6 groups", () => {
    expect(ASIAN_CUP_2027.flatMap(([, t]) => t)).toHaveLength(24);
    const p = asianCupPage();
    expect(p).toContain("/country/state-of-palestine");
    expect(p.match(/<h2>Group [A-F]<\/h2>/g)).toHaveLength(6);
  });
});
