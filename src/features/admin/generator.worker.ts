/// <reference lib="webworker" />
import { generateChallenge, type GenerateInput } from '@/lib/engine/generator';

// Runs the deterministic generator off the main thread so the admin UI stays responsive.
self.onmessage = (e: MessageEvent<GenerateInput>) => {
  const started = performance.now();
  const result = generateChallenge(e.data);
  (self as unknown as Worker).postMessage({ result, ms: Math.round(performance.now() - started) });
};
