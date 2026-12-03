import type { Reply, Request } from "./messages";

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void };
type Listener = (reply: Extract<Reply, { type: "status" | "progress" }>) => void;

type Body =
  | Omit<Extract<Request, { type: "init" }>, "id">
  | Omit<Extract<Request, { type: "inspect" }>, "id">
  | Omit<Extract<Request, { type: "check" }>, "id">
  | Omit<Extract<Request, { type: "run" }>, "id">;

class EngineClient {
  private worker: Worker | null = null;
  private next = 1;
  private pending = new Map<number, Pending>();
  private listeners = new Set<Listener>();

  private start(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<Reply>) => {
      const reply = event.data;
      if (reply.type === "status" || reply.type === "progress") {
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
