/** How long an answer may be reused. Another server instance can't be told of a change, so this is the longest it may miss one. */
const KEEP_MS = 30_000;
const MAX_KEPT = 1000;

/**
 * Answers from the database, kept in this instance's memory for a short while.
 *
 * Only found answers are kept, so access given to someone works at once. Time is the wall clock because it
 * goes on while a serverless instance is paused, and using an answer doesn't extend it.
 */
export class Recent<T> {
  private readonly kept = new Map<string, { value: T; until: number }>();
  /** Goes up with every `forget`, so that a lookup already on its way can't bring back what was forgotten. */
  private forgotten = 0;

  /** `expiresAt` ends an answer sooner than usual. */
  async get(key: string, load: () => Promise<{ value: T; expiresAt?: Date } | null>): Promise<T | null> {
    const known = this.kept.get(key);
    if (known && Date.now() < known.until) return known.value;
    this.kept.delete(key);
    const forgotten = this.forgotten;
    const askedAt = Date.now();
    const found = await load();
    if (!found) return null;
    if (forgotten === this.forgotten) {
      // The oldest goes first.
      if (this.kept.size >= MAX_KEPT) this.kept.delete(this.kept.keys().next().value!);
      this.kept.set(key, { value: found.value, until: Math.min(askedAt + KEEP_MS, found.expiresAt?.getTime() ?? Infinity) });
    }
    return found.value;
  }

  /** Call it once the change is committed: before that, a lookup would still find the old answer. */
  forget(isStale: (key: string, value: T) => boolean) {
    this.forgotten++;
    for (const [key, { value }] of this.kept) if (isStale(key, value)) this.kept.delete(key);
  }
}
