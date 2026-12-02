import { describe, expect, test } from "bun:test";
import { createKv, kv } from "../../src/lib/kv";

describe("Cloudflare KV", () => {
  test("is disabled without an API token", () => {
    expect(createKv({ enabled: true, apiToken: "" })).toBeNull();
  });

  test("is disabled in tests by default", () => {
    expect(kv).toBeNull();
  });

  test("creates a REST-backed Keyv instance when configured", () => {
    const store = createKv({
      enabled: true,
      accountId: "account",
      namespaceId: "namespace",
      apiToken: "token",
    });

    expect(store).not.toBeNull();
    expect(typeof store?.get).toBe("function");
    expect(typeof store?.set).toBe("function");
  });
});
