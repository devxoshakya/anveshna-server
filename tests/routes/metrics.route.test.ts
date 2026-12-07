import { afterEach, describe, expect, test } from "bun:test";
import app from "../../src/index";
import { registry } from "../../src/lib/metrics";

const originalEnv = {
  NODE_ENV: process.env.NODE_ENV,
  METRICS_TOKEN: process.env.METRICS_TOKEN,
  METRICS_ENABLED: process.env.METRICS_ENABLED,
};

function restoreEnv() {
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

afterEach(restoreEnv);

async function routesInRequestMetric(): Promise<string[]> {
  const metric = (await registry.getMetricsAsJSON()).find(
    (entry) => entry.name === "anveshna_http_requests_total",
  ) as { values?: Array<{ labels: Record<string, string> }> } | undefined;
  return [...new Set((metric?.values ?? []).map((value) => value.labels.route))];
}

describe("metrics endpoint", () => {
  test("serves the Prometheus exposition outside production without a token", async () => {
    process.env.NODE_ENV = "test";
    delete process.env.METRICS_TOKEN;
    delete process.env.METRICS_ENABLED;

    const response = await app.request("/metrics");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/plain");

    const body = await response.text();
    expect(body).toContain("anveshna_http_requests_total");
    expect(body).toContain("anveshna_provider_requests_total");
    expect(body).toContain("anveshna_cache_requests_total");
    expect(body).toContain("anveshna_info");
    expect(body).toContain("process_cpu_seconds_total");
  });

  test("requires the bearer token when one is configured", async () => {
    process.env.NODE_ENV = "test";
    process.env.METRICS_TOKEN = "super-secret";

    expect((await app.request("/metrics")).status).toBe(401);

    const wrong = await app.request("/metrics", {
      headers: { Authorization: "Bearer nope" },
    });
    expect(wrong.status).toBe(401);

    const ok = await app.request("/metrics", {
      headers: { Authorization: "Bearer super-secret" },
    });
    expect(ok.status).toBe(200);
  });

  test("is hidden in production when no token is set", async () => {
    process.env.NODE_ENV = "production";
    delete process.env.METRICS_TOKEN;

    const response = await app.request("/metrics");
    expect(response.status).toBe(404);
  });

  test("can be disabled entirely", async () => {
    process.env.NODE_ENV = "test";
    delete process.env.METRICS_TOKEN;
    process.env.METRICS_ENABLED = "0";

    expect((await app.request("/metrics")).status).toBe(404);
  });

  test("monitoring endpoints are not request analytics", async () => {
    process.env.NODE_ENV = "test";
    delete process.env.METRICS_TOKEN;
    delete process.env.METRICS_ENABLED;

    await app.request("/health");
    await app.request("/metrics");

    const routes = await routesInRequestMetric();
    expect(routes).not.toContain("/health");
    expect(routes).not.toContain("/metrics");
  });
});
