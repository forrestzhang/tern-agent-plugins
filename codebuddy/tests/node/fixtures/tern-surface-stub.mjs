import { appendFileSync } from 'node:fs';

function log(line) {
  const p = process.env.SURFACE_STUB_LOG;
  if (p) appendFileSync(p, `${line}\n`);
}

export function node(kind, props, children) {
  return { kind, props, children };
}

export function plain(n) {
  return `plain:${n?.kind ?? 'unknown'}`;
}

export async function connect(opts) {
  log(`connect app=${opts?.app ?? ''}`);
  let closed = false;
  const surface = {
    get closed() { return closed; },
    render(n) { log(`render ${n?.kind ?? ''}`); },
    close(closeOpts) {
      const keep = closeOpts?.keep;
      log(`surface.close:start keep=${keep}`);
      // Simulate TSP frame flush taking real async time; an unawaited close would exit first.
      return new Promise((resolve) => {
        setTimeout(() => {
          closed = true;
          log('surface.close:end');
          resolve();
        }, 120);
      });
    },
  };
  return {
    open(openOpts) {
      log(`session.open mode=${openOpts?.mode ?? ''}`);
      return surface;
    },
    async close() {
      log('session.close');
    },
    [Symbol.asyncIterator]() {
      return { next: () => new Promise(() => {}) };
    },
  };
}
