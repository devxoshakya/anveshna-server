import { describe, expect, test } from "bun:test";
import { mapSkipTimes } from "../../src/providers/aniskip";

describe("mapSkipTimes", () => {
  test("maps op to intro and ed to outro", () => {
    expect(
      mapSkipTimes([
        { skipType: "op", interval: { startTime: 3.221, endTime: 93.221 } },
        {
          skipType: "ed",
          interval: { startTime: 1417.135, endTime: 1507.135 },
        },
      ]),
    ).toEqual({
      intro: { start: 3.221, end: 93.221 },
      outro: { start: 1417.135, end: 1507.135 },
    });
  });

  test("leaves a missing type null", () => {
    expect(
      mapSkipTimes([
        { skipType: "op", interval: { startTime: 10, endTime: 100 } },
      ]),
    ).toEqual({ intro: { start: 10, end: 100 }, outro: null });
  });

  test("rejects malformed or inverted intervals", () => {
    expect(
      mapSkipTimes([
        { skipType: "op", interval: { startTime: 100, endTime: 10 } },
        { skipType: "ed", interval: { startTime: 5 } },
      ]),
    ).toEqual({ intro: null, outro: null });
    expect(mapSkipTimes(undefined)).toEqual({ intro: null, outro: null });
  });
});
