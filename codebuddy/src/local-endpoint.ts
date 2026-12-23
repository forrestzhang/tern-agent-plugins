import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, readlinkSync } from 'node:fs';

/**
 * Parse `lsof -nP -F n` output into loopback HTTP URLs, preferring 127.0.0.1 bindings.
 */
export function parseLsofListenUrls(output: string): string[] {
  const preferred: string[] = [];
  const rest: string[] = [];
  for (const line of output.split('\n')) {
    if (!line.startsWith('n')) continue;
    const m = /^(.*):(\d+)$/.exec(line.slice(1).trim());
    if (!m) continue;
    const host = m[1].replace(/^\[|\]$/g, '');
    const port = Number(m[2]);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) continue;
    let url: string | undefined;
    let isPreferred = false;
    if (host === '127.0.0.1') {
      url = `http://127.0.0.1:${port}`;
      isPreferred = true;
    } else if (host === '*' || host === '0.0.0.0' || host === '::') {
      url = `http://127.0.0.1:${port}`;
    } else if (host === '::1') {
      url = `http://[::1]:${port}`;
    } else if (host.startsWith('::ffff:127.')) {
      url = `http://${host.slice('::ffff:'.length)}:${port}`;
    }
    if (url) {
      const target = isPreferred ? preferred : rest;
      if (!target.includes(url)) target.push(url);
    }
  }
  return [...preferred, ...rest];
}

/**
 * Linux without lsof: match this exact PID's socket inodes against /proc/net/tcp LISTEN entries.
 */
function detectLinuxListenUrls(pid: number): string[] {
  const fdDir = `/proc/${pid}/fd`;
  const inodes = new Set<string>();
  for (const fd of readdirSync(fdDir)) {
    try {
      const m = /^socket:\[(\d+)\]$/.exec(readlinkSync(`${fdDir}/${fd}`));
      if (m) inodes.add(m[1]);
    } catch { /* fd may close concurrently */ }
  }
  if (!inodes.size) return [];
  const preferred: string[] = [];
  const rest: string[] = [];
  for (const file of ['/proc/net/tcp', '/proc/net/tcp6']) {
    let text: string;
    try { text = readFileSync(file, 'utf8'); } catch { continue; }
    for (const line of text.split('\n').slice(1)) {
      const cols = line.trim().split(/\s+/);
      if (cols.length < 10 || cols[3] !== '0A' || !inodes.has(cols[9])) continue;
      const [addrHex, portHex] = cols[1].split(':');
      const port = Number.parseInt(portHex, 16);
      if (!Number.isInteger(port) || port <= 0 || port > 65535) continue;
      const url = `http://127.0.0.1:${port}`;
      if (addrHex.toUpperCase() === '0100007F') {
        if (!preferred.includes(url)) preferred.push(url);
      } else if (/^0+$/i.test(addrHex)) {
        if (!rest.includes(url)) rest.push(url);
      }
    }
  }
  return [...preferred, ...rest];
}

/**
 * Find the `http://127.0.0.1:<dynamic port>` HTTP server bound to a specific CodeBuddy child process PID.
 * The port is kernel-assigned per process and written into SERVER__PORT at startup; binding by PID
 * guarantees each ACP session reports its own endpoint rather than another running agent's.
 */
export function detectLocalEndpointUrlSync(pid: number | undefined): string | undefined {
  if (pid === undefined || !Number.isInteger(pid) || pid <= 0) return undefined;
  try {
    if (process.platform === 'linux') {
      const urls = detectLinuxListenUrls(pid);
      if (urls.length) return urls[0];
    }
    const bins = existsSync('/usr/sbin/lsof') ? ['/usr/sbin/lsof', 'lsof'] : ['lsof'];
    for (const bin of bins) {
      try {
        const out = execFileSync(bin, ['-nP', '-F', 'n', '-iTCP', '-sTCP:LISTEN', '-a', '-p', String(pid)], {
          encoding: 'utf8',
          timeout: 1500,
          stdio: ['ignore', 'pipe', 'ignore'],
        });
        const urls = parseLsofListenUrls(out);
        if (urls.length) return urls[0];
      } catch { /* lsof exits 1 when nothing matched; try next binary */ }
    }
  } catch { /* best-effort discovery */ }
  return undefined;
}
