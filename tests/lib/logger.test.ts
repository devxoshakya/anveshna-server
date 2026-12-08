import { describe, expect, test } from "bun:test";
import { createLogger } from "../../src/lib/logger";

function sink() {
  const lines: string[] = [];
  return {
    lines,
    stream: {
      write(message: string) {
        lines.push(message);
      },
    },
  };
}

describe("structured logger", () => {
  test("writes parseable JSON with service and level fields", async () => {
    const { lines, stream } = sink();
    const logger = await createLogger({ level: "info", destination: stream });

    logger.info({ route: "/api/home" }, "request_completed");

    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0]);
    expect(entry.service).toBe("anveshna-api");
    expect(entry.level).toBe("info");
    expect(entry.msg).toBe("request_completed");
    expect(entry.route).toBe("/api/home");
    expect(entry.env).toBeTruthy();
    expect(entry.version).toBeTruthy();
    expect(entry.time).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  test("redacts credentials, tokens and stream URLs", async () => {
    const { lines, stream } = sink();
    const logger = await createLogger({ level: "info", destination: stream });

    logger.info(
      {
        token: "SECRET_TOKEN",
        url: "https://cdn.example/video.m3u8?token=SECRET_TOKEN",
        headers: { authorization: "Bearer SECRET_TOKEN", cookie: "sid=SECRET" },
        nested: {
          apiKey: "SECRET_TOKEN",
          m3u8: "https://cdn.example/SECRET_TOKEN.m3u8",
          embedUrl: "https://cdn.example/SECRET_TOKEN",
        },
      },
      "sensitive",
    );

    const entry = JSON.parse(lines[0]);
    expect(lines[0]).not.toContain("SECRET");
    expect(entry.token).toBe("[REDACTED]");
    expect(entry.url).toBe("[REDACTED]");
    expect(entry.headers.authorization).toBe("[REDACTED]");
    expect(entry.headers.cookie).toBe("[REDACTED]");
    expect(entry.nested.apiKey).toBe("[REDACTED]");
    expect(entry.nested.m3u8).toBe("[REDACTED]");
    expect(entry.nested.embedUrl).toBe("[REDACTED]");
  });

  test("serializes errors with type, message and stack", async () => {
    const { lines, stream } = sink();
    const logger = await createLogger({ level: "error", destination: stream });

    logger.error({ err: new Error("upstream failed") }, "request_failed");

    const entry = JSON.parse(lines[0]);
    expect(entry.err.type).toBe("Error");
    expect(entry.err.message).toBe("upstream failed");
    expect(entry.err.stack).toBeTruthy();
  });

  test("keeps request ids isolated across concurrent child loggers", async () => {
    const { lines, stream } = sink();
    const logger = await createLogger({ level: "info", destination: stream });
    const ids = Array.from({ length: 25 }, (_, index) => `req-${index}`);

    await Promise.all(
      ids.map(async (requestId) => {
        const child = logger.child({ requestId });
        await Bun.sleep(Math.floor(Math.random() * 5));
        child.info({ route: "/api/home" }, "request_completed");
      }),
    );

    const parsed = lines.map((line) => JSON.parse(line));
    expect(parsed).toHaveLength(ids.length);
    expect(new Set(parsed.map((entry) => entry.requestId)).size).toBe(ids.length);
    expect(parsed.every((entry) => entry.msg === "request_completed")).toBe(true);
  });
});
