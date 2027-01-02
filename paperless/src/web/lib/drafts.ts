/* What was typed but not saved. Kept on this device for each account, so it is still there after moving on, a refresh or a lost connection. */

const PREFIX = "drafts.";
const KEPT_DAYS = 14;
const DAY_MS = 86_400_000;
/** For browsers that refuse storage. */
const memory = new Map<string, string>();
/** Whose drafts these are. Until that is known nothing is read or kept, so nobody meets another person's entries. */
let owner: string | null = null;
export function openDrafts(account: string) {
  owner = account;
  // The first version didn't say whose they were, so they can't be shown to anyone.
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith("draft.")) localStorage.removeItem(key);
  } catch {
    // Nothing was kept there.
  }
}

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
const startOfKeys = () => `${PREFIX}${owner}.`;
function keys(): string[] {
  if (!owner) return [];
  let stored: string[] = [];
  try {
    stored = Object.keys(localStorage);
  } catch {
    // Only what is in memory.
  }
  return [...stored, ...memory.keys()].filter((key) => key.startsWith(startOfKeys()));
}
const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** One kind of draft. Keys start with the school, so schools never mix. */
export class DraftStore<T> {
  constructor(private readonly name: string) {}
  private get prefix() {
    return `${startOfKeys()}${this.name}.`;
  }

  get(key: string): T | null {
    const stored = owner && read(this.prefix + key);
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
    if (owner) write(this.prefix + key, JSON.stringify({ at: Date.now(), value }));
  }
  delete(key: string) {
    if (owner) remove(this.prefix + key);
  }
  /** `sent` has been saved. A draft changed since then stays. Returns what stays. */
  settle(key: string, sent: T): T | null {
    const kept = this.get(key);
    if (kept === null || !isSame(kept, sent)) return kept;
    this.delete(key);
    return null;
  }
  /** Keys with a draft, without the part they all start with. */
  keysUnder(start: string): string[] {
    return keys()
      .filter((key) => key.startsWith(this.prefix + start) && this.get(key.slice(this.prefix.length)) !== null)
      .map((key) => key.slice((this.prefix + start).length));
  }
}

/** Drafts made of separate fields, such as one per class. */
export class FieldDrafts<V> extends DraftStore<Record<string, V>> {
  /** Without any fields there is nothing to keep. */
  keep(key: string, fields: Record<string, V>) {
    if (Object.keys(fields).length) this.set(key, fields);
    else this.delete(key);
  }
  /** `sent` has been saved. Fields changed since then stay, including ones put back to the value from `before`. */
  settleFields(key: string, sent: Record<string, V>, before: Record<string, V>) {
    const kept = this.get(key) ?? {};
    for (const [name, value] of Object.entries(sent)) {
      if (!(name in kept)) kept[name] = before[name]!;
      else if (isSame(kept[name], value)) delete kept[name];
    }
    this.keep(key, kept);
  }
}
export const hasDrafts = () => keys().length > 0;
export const clearDrafts = () => keys().forEach(remove);
