// One background pass at a time per `key` of `view`, which holds the pass's start time (0: none).
// A pass that throws still clears it. One a mod reload strands never settles, so after 2 min
// `busy` says no and another may start; `current()` tells the old one it was replaced.
const STRANDED = 120000;

export const busy = (view, key, now = Date.now()) => now - (view[key] || 0) < STRANDED;

export function startPass(view, key, cx, label, body) {
  const started = (view[key] = Date.now());
  const current = () => view[key] === started;
  cx.spawn(async (cx) => {
    try {
      await body(cx, current);
    } catch (e) {
      console.log(`mh-spaces: ${label}: ${e?.stack ?? e}`);
    } finally {
      if (current()) view[key] = 0;
    }
  });
}
