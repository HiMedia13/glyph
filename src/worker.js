// worker.js — run synthesis off the main thread so the UI never freezes.
import { synthesize } from './synth.js';

self.onmessage = (e) => {
  const { pos, neg, opts } = e.data;
  const result = synthesize(pos, neg, {
    ...opts,
    onProgress: (popped, ms) => self.postMessage({ type: 'progress', popped, ms }),
  });
  self.postMessage({ type: 'done', result });
};
