import { AppError } from "./errors.ts";

const MAX_CALLERS = 10_000;

/**
 * Turns a caller away after too many failures. Successes don't count, as a whole school can share one address.
 * Kept in this instance's memory, so other instances count for themselves.
 */
export class FailureLimit {
  private readonly failures = new Map<string, { count: number; until: number }>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  check(caller: string) {
    const known = this.failures.get(caller);
    if (known && known.count >= this.max && Date.now() < known.until) throw new AppError(429, "too_many_attempts", "Too many failed sign-ins. Try again in a few minutes.");
  }

  add(caller: string) {
    const known = this.failures.get(caller);
    if (known && Date.now() < known.until) {
      known.count++;
      return;
    }
    this.failures.delete(caller);
    // The oldest goes first.
    if (this.failures.size >= MAX_CALLERS) this.failures.delete(this.failures.keys().next().value!);
    this.failures.set(caller, { count: 1, until: Date.now() + this.windowMs });
  }
}
