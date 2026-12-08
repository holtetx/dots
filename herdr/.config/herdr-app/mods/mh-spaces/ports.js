// Listening TCP ports of the programs under each terminal, for the port chips on sidebar rows.
// No Herdr imports: ports.test.mjs runs this with node.

// Ports the system hands out by itself (IANA's dynamic range): Claude Code's own sockets, a
// browser's debug port. A dev server asks for a port by number, below these.
export const EPHEMERAL = 49152;

// `lsof -iTCP -sTCP:LISTEN -P -n -Fpn`: "p<pid>" then one "n<address>:<port>" per socket.
export function parseLsof(text) {
  const out = new Map(); // pid -> Set(port)
  let pid = null;
  for (const line of text.split("\n")) {
    if (line[0] === "p") pid = Number(line.slice(1));
    const port = line[0] === "n" ? Number(line.slice(line.lastIndexOf(":") + 1)) : NaN;
    if (pid && port > 0 && port < EPHEMERAL) out.set(pid, (out.get(pid) ?? new Set()).add(port));
  }
  return out;
}

// `ps -axo pid=,ppid=`: pid -> parent pid.
export function parsePs(text) {
  const out = new Map();
  for (const line of text.split("\n")) {
    const m = line.trim().match(/^(\d+)\s+(\d+)$/);
    if (m) out.set(Number(m[1]), Number(m[2]));
  }
  return out;
}

// Each terminal's ports: those of processes that descend from its pid. The Mac's own
// services and editors listen too; they descend from no terminal and are left out.
// terminals: [{ address, pid }] -> Map(address -> [port], sorted)
export function portsByTerminal(listening, parents, terminals) {
  const owner = new Map(terminals.filter((t) => t.pid).map((t) => [t.pid, t.address]));
  const out = new Map();
  for (const [pid, ports] of listening) {
    let at = pid;
    for (let hops = 0; at && at !== 1 && !owner.has(at) && hops < 64; hops++) at = parents.get(at);
    const address = owner.get(at);
    if (address) out.set(address, [...new Set([...(out.get(address) ?? []), ...ports])].sort((a, b) => a - b));
  }
  return out;
}
