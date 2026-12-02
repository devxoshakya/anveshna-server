import { validator } from "hono-openapi";
import type { z } from "zod";

function formatIssues(
  issues: readonly { message: string; path?: readonly unknown[] }[],
): string {
  const message = issues
    .map((issue) => {
      const path = issue.path
        ?.map((segment) =>
          typeof segment === "object" && segment !== null && "key" in segment
            ? String((segment as { key: unknown }).key)
            : String(segment),
        )
        .filter(Boolean)
        .join(".");

      return path ? `${path}: ${issue.message}` : issue.message;
    })
    .join("; ");

  return message || "Invalid request";
}

/**
 * Query-string validation with one consistent error envelope for every route.
 * The OpenAPI request schema is generated from the same Zod schema.
 */
export function validateQuery<T extends z.ZodType>(schema: T) {
  return validator("query", schema, (result, c) => {
    if (!result.success) {
      return c.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: formatIssues(result.error),
          },
        },
        400,
      );
    }
  });
}

export function validateParams<T extends z.ZodType>(schema: T) {
  return validator("param", schema, (result, c) => {
    if (!result.success) {
      return c.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: formatIssues(result.error),
          },
        },
        400,
      );
    }
  });
}
