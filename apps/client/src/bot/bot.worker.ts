import { initPhysics } from '@goli/sim';
import { chooseShot, type BotDecision, type BotRequest } from '@goli/bot';

// Typed locally: a `webworker` lib reference would leak worker globals into the DOM code.
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<{ id: number; req: BotRequest }>) => void) | null;
  postMessage(msg: unknown): void;
};

const ready = initPhysics();

scope.onmessage = async (e) => {
  await ready;
  const { id, req } = e.data;
  try {
    const decision: BotDecision = chooseShot(req);
    scope.postMessage({ id, decision });
  } catch (err) {
    scope.postMessage({ id, error: String(err) });
  }
};
