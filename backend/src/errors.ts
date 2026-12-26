export class Problem extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 412 | 413 | 415 | 422 | 428 | 429,
    message: string,
    readonly code?: "accuracy" | "jump",
  ) {
    super(message);
  }
}
