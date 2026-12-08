import { describe, expect, test } from "bun:test";
import { OverloadError } from "../../src/lib/errors";
import { BoundedLimiter } from "../../src/lib/limiter";

describe("bounded limiter", () => {
  test("never runs more than the limit at once", async () => {
    const limiter = new BoundedLimiter("test", 2, 10, 1_000);
    let active = 0;
    let peak = 0;

    await Promise.all(
      Array.from({ length: 8 }, () =>
        limiter.run(async () => {
          active += 1;
          peak = Math.max(peak, active);
          await Bun.sleep(5);
          active -= 1;
        }),
      ),
    );

    expect(peak).toBe(2);
  });

  test("rejects when the queue is full", async () => {
    const limiter = new BoundedLimiter("test", 1, 1, 1_000);
    const release = await limiter.acquire();
    const second = limiter.acquire();

    await expect(limiter.acquire()).rejects.toBeInstanceOf(OverloadError);

    release();
    const releaseSecond = await second;
    releaseSecond();
  });

  test("rejects after the maximum wait", async () => {
    const limiter = new BoundedLimiter("test", 1, 1, 10);
    const release = await limiter.acquire();

    await expect(limiter.acquire()).rejects.toBeInstanceOf(OverloadError);
    release();
  });

  test("nested run does not take a second slot", async () => {
    const limiter = new BoundedLimiter("test", 1, 0, 50);
    const value = await limiter.run(() =>
      limiter.run(async () => "nested"),
    );

    expect(value).toBe("nested");
  });
});
