import { describe, expect, it } from "vitest";
import { positionBetween } from "./board-order";

describe("positionBetween", () => {
  it("takes the midpoint between two neighbours", () => {
    expect(positionBetween(1, 3)).toEqual({ position: 2, renumber: false });
  });

  it("steps past the neighbour at either end of the column", () => {
    expect(positionBetween(4, undefined)).toEqual({ position: 5, renumber: false });
    expect(positionBetween(undefined, 4)).toEqual({ position: 3, renumber: false });
  });

  it("starts an empty column at zero", () => {
    expect(positionBetween(undefined, undefined)).toEqual({ position: 0, renumber: false });
  });

  it("asks for a renumber when the neighbours share a position", () => {
    expect(positionBetween(0, 0).renumber).toBe(true);
  });
});
