import type { Reply, Request } from "./messages";

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void };
type Notice = Extract<Reply, { type: "status" | "progress" | "scenario-progress" }>;
type Listener = (reply: Notice) => void;

type Body =
  | Omit<Extract<Request, { type: "init" }>, "id">
  | Omit<Extract<Request, { type: "inspect" }>, "id">
  | Omit<Extract<Request, { type: "check" }>, "id">
  | Omit<Extract<Request, { type: "run" }>, "id">
  | Omit<Extract<Request, { type: "locations" }>, "id">
  | Omit<Extract<Request, { type: "scenario" }>, "id">
  | Omit<Extract<Request, { type: "profile-sales" }>, "id">
  | Omit<Extract<Request, { type: "profile-state" }>, "id">;

class EngineClient {
  private worker: Worker | null = null;
  private next = 1;
  private pending = new Map<number, Pending>();
  private listeners = new Set<Listener>();
  private loading: Promise<void> | null = null;

  private start(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<Reply>) => {
      const reply = event.data;
      if (!("id" in reply)) {
        this.listeners.forEach((listener) => listener(reply));
        return;
      }
      const waiting = this.pending.get(reply.id);
      if (!waiting) return;
      this.pending.delete(reply.id);
      if (reply.type === "done") waiting.resolve(reply.payload);
      else waiting.reject(new Error(reply.message));
    };
    this.worker = worker;
    return worker;
  }

  init(): Promise<void> {
    if (!this.loading) {
      const bundleUrl = new URL(`${import.meta.env.BASE_URL}py/scentra.zip`, window.location.href);
      this.loading = this.request<void>({ type: "init", bundleUrl: bundleUrl.href });
      this.loading.catch(() => (this.loading = null));
    }
    return this.loading;
  }

  listen(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  request<T>(body: Body, transfer: Transferable[] = []): Promise<T> {
    const worker = this.start();
    const id = this.next++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
      worker.postMessage({ ...body, id }, transfer);
    });
  }
}

export const engine = new EngineClient();
