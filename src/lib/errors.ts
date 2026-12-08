/**
 * Errors that map to a controlled HTTP response instead of a generic 500.
 * Cache and admission failures must never turn into unlimited upstream work.
 */
export class CacheUnavailableError extends Error {
  readonly status = 503;
  readonly code = "CACHE_UNAVAILABLE";
  readonly retryAfterSeconds = 5;

  constructor(message = "Cache unavailable") {
    super(message);
    this.name = "CacheUnavailableError";
  }
}

export class OverloadError extends Error {
  readonly status = 503;
  readonly code = "OVERLOADED";
  readonly retryAfterSeconds = 2;

  constructor(message = "Server overloaded") {
    super(message);
    this.name = "OverloadError";
  }
}
