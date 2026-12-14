/** Thrown anywhere in a handler; app.onError turns it into `{error: CODE}`. Codes are safe to show to clients. */
export class ApiError extends Error {
  readonly status: 400 | 401 | 403 | 404 | 409 | 410 | 413 | 422 | 429 | 502 | 503;
  readonly code: string;
  constructor(status: ApiError['status'], code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}
