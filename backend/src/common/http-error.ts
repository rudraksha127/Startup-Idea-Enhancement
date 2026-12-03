/**
 * An error carrying an HTTP status. The central error handler (middleware/error-handler.ts)
 * already responds with `err.status`, so throwing one of these yields a precise status code.
 */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
    /** Extra, client-safe fields merged into the JSON error body (e.g. `duplicateOf`). */
    public readonly details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "HttpError";
  }
}
