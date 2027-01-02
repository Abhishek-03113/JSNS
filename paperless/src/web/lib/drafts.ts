/* What was typed but not saved. Kept on this device, so it is still there after moving on, a refresh or a lost connection. */

const PREFIX = "draft.";
const KEPT_DAYS = 14;
const DAY_MS = 86_400_000;
/** For browsers that refuse storage. */
const memory = new Map<string, string>();

function read(key: string): string | null {
  try {
    return localStorage.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    memory.set(key, value);
  }
}
function remove(key: string) {
  memory.delete(key);
  try {
    localStorage.removeItem(key);
  } catch {
    // Nothing was kept there.
  }
}
function keys(): string[] {
  try {
    return [...Object.keys(localStorage), ...memory.keys()].filter((key) => key.startsWith(PREFIX));
  } catch {
    return [...memory.keys()];
  }
}

/** One kind of draft. Keys start with the school, so schools never mix. */
export class DraftStore<T> {
  private readonly prefix: string;
  constructor(name: string) {
    this.prefix = `${PREFIX}${name}.`;
  }
  get(key: string): T | null {
    const stored = read(this.prefix + key);
    if (!stored) return null;
    try {
      const { at, value } = JSON.parse(stored) as { at: number; value: T };
      if (Date.now() - at < KEPT_DAYS * DAY_MS) return value;
    } catch {
      // Not readable, so not usable.
    }
    this.delete(key);
    return null;
  }
  set(key: string, value: T) {
    write(this.prefix + key, JSON.stringify({ at: Date.now(), value }));
  }
  delete(key: string) {
    remove(this.prefix + key);
  }
  /** Keys with a draft, without the part they all start with. */
  keysUnder(start: string): string[] {
    return keys()
      .filter((key) => key.startsWith(this.prefix + start) && this.get(key.slice(this.prefix.length)) !== null)
      .map((key) => key.slice((this.prefix + start).length));
  }
}
export const hasDrafts = () => keys().length > 0;
export const clearDrafts = () => keys().forEach(remove);
