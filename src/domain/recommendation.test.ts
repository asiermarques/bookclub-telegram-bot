import { describe, expect, it } from "vitest";
import { toRating } from "./recommendation.ts";

describe("Rating (008 BR-002)", () => {
  it.each([1, 2, 3, 4, 5])("accepts %i stars", (value) => {
    expect(toRating(value)).toBe(value);
  });

  it.each([0, 6, -1, 2.5, Number.NaN, Number.POSITIVE_INFINITY])("rejects %d", (value) => {
    expect(toRating(value)).toBeNull();
  });
});
