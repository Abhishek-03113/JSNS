export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

/** Too much to do right now. Nothing was changed, and the same request may work in a moment. */
export const busyError = () => new AppError(503, "busy", "The server is busy. Nothing was changed; try again in a moment.");
