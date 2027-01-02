/* One school's data. Answers are kept for a moment, so going back to a section is instant, and dropped whenever something is saved. */
import { api, type Method } from "./api.ts";

const FRESH_MS = 30_000;

interface Answer {
  promise: Promise<unknown>;
  controller: AbortController;
  /** Parts of the page waiting for it. The request is cancelled when the last one leaves. */
  waiting: number;
  doneAt: number | null;
}

export class SchoolClient {
  private readonly answers = new Map<string, Answer>();
  private readonly writes = new Map<string, Promise<void>>();

  constructor(private readonly base: string) {}

  url = (path: string) => this.base + path;

  async get<T>(path: string, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted();
    const answer = this.fresh(path) ?? this.request(path);
    if (answer.doneAt !== null) return answer.promise as Promise<T>;
    answer.waiting++;
    if (!signal) return answer.promise as Promise<T>;
    return new Promise<T>((resolve, reject) => {
      const leave = () => {
        if (--answer.waiting === 0 && answer.doneAt === null) {
          answer.controller.abort();
          if (this.answers.get(path) === answer) this.answers.delete(path);
        }
        reject(signal.reason);
      };
      signal.addEventListener("abort", leave, { once: true });
      (answer.promise as Promise<T>).then(resolve, reject).finally(() => signal.removeEventListener("abort", leave));
    });
  }

  /** Fetches ahead of need. Failing is fine: the real request will say so. */
  prefetch(path: string) {
    if (!this.fresh(path)) this.request(path).waiting++;
  }

  /** Sends one change. Pressing twice sends it once. */
  send(method: Exclude<Method, "GET">, path: string, body?: unknown): Promise<void> {
    const key = `${method} ${path} ${JSON.stringify(body)}`;
    const underway = this.writes.get(key);
    if (underway) return underway;
    const sent = api<void>(method, this.url(path), body).finally(() => {
      this.writes.delete(key);
      this.forget();
    });
    this.writes.set(key, sent);
    return sent;
  }

  /** The next look asks the server again. */
  forget() {
    this.answers.clear();
  }

  private fresh(path: string): Answer | null {
    const answer = this.answers.get(path);
    return answer && (answer.doneAt === null || Date.now() - answer.doneAt < FRESH_MS) ? answer : null;
  }
  private request(path: string): Answer {
    const controller = new AbortController();
    const answer: Answer = { controller, waiting: 0, doneAt: null, promise: api("GET", this.url(path), undefined, controller.signal) };
    this.answers.set(path, answer);
    answer.promise.then(
      () => (answer.doneAt = Date.now()),
      () => this.answers.get(path) === answer && this.answers.delete(path),
    );
    return answer;
  }
}
