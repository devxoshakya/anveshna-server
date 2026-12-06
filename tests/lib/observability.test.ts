import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import {
  registerHttpMetrics,
  requestObservability,
  type AppEnv,
} from "../../src/lib/observability";
import { registry } from "../../src/lib/metrics";

async function metricValue(
  name: string,
  labels: Record<string, string> = {},
): Promise<number> {
  const metric = (await registry.getMetricsAsJSON()).find(
    (entry) => entry.name === name,
  ) as { values?: Array<{ labels: Record<string, string>; value: number }> } | undefined;

  const row = metric?.values?.find((value) =>
    Object.entries(labels).every(
      ([key, expected]) => value.labels?.[key] === expected,
    ),
  );
  return row?.value ?? 0;
}

function testApp() {
  const app = new Hono<AppEnv>();
  app.use("*", requestObservability());
  app.use("*", registerHttpMetrics);

  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  app.get("/ok", (c) => c.text("ok"));
  app.get("/anime/:id", (c) => c.json({ id: c.req.param("id") }));
  app.get("/slow", async (c) => {
    await gate;
    return c.text("done");
  });
  app.get("/boom", () => {
    throw new Error("kaboom");
  });
  app.onError((error, c) => {
    c.set("errorKind", "internal");
    c.set("error", { type: error.name, message: error.message });
    return c.json({ error: "boom" }, 500);
  });

  return { app, release: () => release?.() };
}

describe("request observability", () => {
  test("uses the route template as the label, never the raw id", async () => {
    const { app } = testApp();
    const response = await app.request("/anime/154587");
    expect(response.status).toBe(200);
    expect(response.headers.get("x-request-id")).toBeTruthy();

    expect(
      await metricValue("anveshna_http_requests_total", {
        route: "/anime/:id",
        method: "GET",
        status: "200",
      }),
    ).toBeGreaterThan(0);

    const metric = (await registry.getMetricsAsJSON()).find(
      (entry) => entry.name === "anveshna_http_requests_total",
    ) as { values?: Array<{ labels: Record<string, string> }> } | undefined;

    for (const value of metric?.values ?? []) {
      expect(value.labels.route).not.toContain("154587");
    }
  });

  test("tracks concurrency and returns the gauge to zero", async () => {
    const { app, release } = testApp();
    const pending = app.request("/slow");

    await Bun.sleep(20);
    expect(await metricValue("anveshna_http_requests_in_flight")).toBe(1);

    release();
    await pending;
    expect(await metricValue("anveshna_http_requests_in_flight")).toBe(0);
  });

  test("counts an exception once with its kind and status", async () => {
    const { app } = testApp();
    const before = await metricValue("anveshna_http_errors_total", {
      route: "/boom",
      status: "500",
      kind: "internal",
    });

    const response = await app.request("/boom");
    expect(response.status).toBe(500);

    expect(
      await metricValue("anveshna_http_errors_total", {
        route: "/boom",
        status: "500",
        kind: "internal",
      }),
    ).toBe(before + 1);
  });

  test("preserves a caller-supplied safe request id", async () => {
    const { app } = testApp();
    const response = await app.request("/ok", {
      headers: { "x-request-id": "client-request-123" },
    });
    expect(response.headers.get("x-request-id")).toBe("client-request-123");
  });

  test("replaces an unsafe request id", async () => {
    const { app } = testApp();
    const response = await app.request("/ok", {
      headers: { "x-request-id": "bad id with spaces" },
    });
    const id = response.headers.get("x-request-id");
    expect(id).not.toBe("bad id with spaces");
    expect(id).toMatch(/^[A-Za-z0-9._-]{8,64}$/);
  });
});
