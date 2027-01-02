import { afterEach, expect, setSystemTime, test } from "bun:test";
import { Recent } from "../src/recent.ts";

const START = new Date("2027-01-01T09:00:00Z");
const after = (ms: number) => setSystemTime(new Date(+START + ms));
/** Counts its lookups. */
function source(answer: { value: string; expiresAt?: Date } | null) {
  const load = async () => (load.count++, answer);
  load.count = 0;
  return load;
}
afterEach(() => void setSystemTime());

test("an answer is reused for 30 seconds from when it was asked, however often it is used", async () => {
  after(0);
  const recent = new Recent<string>();
  const load = source({ value: "yes" });
  for (const ms of [0, 20_000, 29_999]) {
    after(ms);
    expect(await recent.get("a", load)).toBe("yes");
  }
  expect(load.count).toBe(1);
  after(30_000);
  await recent.get("a", load);
  expect(load.count).toBe(2);
});

test("an answer ends with the session it came from", async () => {
  after(0);
  const recent = new Recent<string>();
  const load = source({ value: "yes", expiresAt: new Date(+START + 5000) });
  await recent.get("a", load);
  after(5000);
  await recent.get("a", load);
  expect(load.count).toBe(2);
});

test("a refusal is never kept", async () => {
  const recent = new Recent<string>();
  expect(await recent.get("a", source(null))).toBeNull();
  expect(await recent.get("a", source({ value: "yes" }))).toBe("yes");
});

test("a lookup under way when its answer is forgotten can't bring it back", async () => {
  const recent = new Recent<string>();
  const slow = Promise.withResolvers<{ value: string }>();
  const reading = recent.get("a", () => slow.promise);
  recent.forget((key) => key === "a");
  slow.resolve({ value: "old" });
  await reading;
  expect(await recent.get("a", source(null))).toBeNull();
});

test("only what is stale is forgotten, and no more than 1000 answers are kept", async () => {
  const recent = new Recent<string>();
  for (let i = 0; i <= 1000; i++) await recent.get(String(i), source({ value: "yes" }));
  recent.forget((key) => key === "1000");
  const load = source({ value: "new" });
  expect(await recent.get("1", load)).toBe("yes");
  for (const key of ["0", "1000"]) expect(await recent.get(key, load)).toBe("new");
});
