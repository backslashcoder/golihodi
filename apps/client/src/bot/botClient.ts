import type { BotDecision, BotRequest } from '@goli/bot';

/** Runs bot searches off the main thread so rendering never stutters. */
export class BotClient {
  private readonly worker = new Worker(new URL('./bot.worker.ts', import.meta.url), { type: 'module' });
  private nextId = 1;
  private readonly pending = new Map<number, { resolve: (d: BotDecision) => void; reject: (e: Error) => void }>();

  constructor() {
    this.worker.onmessage = (e: MessageEvent<{ id: number; decision?: BotDecision; error?: string }>) => {
      const p = this.pending.get(e.data.id);
      if (!p) return;
      this.pending.delete(e.data.id);
      if (e.data.decision) p.resolve(e.data.decision);
      else p.reject(new Error(e.data.error ?? 'bot failed'));
    };
  }

  think(req: BotRequest): Promise<BotDecision> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, req }, [req.snapshot.bytes.buffer]);
    });
  }

  /** Drop answers nobody is waiting for any more (e.g. after leaving a match). */
  cancelAll() {
    this.pending.clear();
  }
}
