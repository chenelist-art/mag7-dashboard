/** A small typed store: one value, listeners, no framework. */
export type Status = "idle" | "loading" | "live" | "stale" | "simulated" | "error";
export interface Source<T> { status: Status; data: T | null; message: string }
export interface Store<T> { get(): T; set(next: T): void; subscribe(fn: (v: T) => void): () => void }

export function createStore<T>(initial: T): Store<T> {
  let value = initial;
  const fns = new Set<(v: T) => void>();
  return {
    get: () => value,
    set(next) {
      value = next;
      // One broken listener must not stop the others or the page.
      for (const f of [...fns]) { try { f(value); } catch (e) { console.error("View failed to update", e); } }
    },
    subscribe(fn) { fns.add(fn); fn(value); return () => fns.delete(fn); },
  };
}

/** A data source that loads at most once at a time and never rejects. */
export interface Resource<T> extends Store<Source<T>> { load(force?: boolean): Promise<void> }
export function createResource<T>(fetcher: () => Promise<Source<T>>): Resource<T> {
  const store = createStore<Source<T>>({ status: "idle", data: null, message: "" });
  let running: Promise<void> | null = null;
  return {
    ...store,
    load(force = false) {
      if (running) return running;
      if (!force && store.get().status !== "idle") return Promise.resolve();
      store.set({ status: "loading", data: store.get().data, message: "" });
      running = fetcher()
        .catch((e: unknown): Source<T> => ({ status: "error", data: null, message: String(e) }))
        .then((s) => { running = null; store.set(s); });
      return running;
    },
  };
}
