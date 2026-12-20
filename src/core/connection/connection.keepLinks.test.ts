import { type NetworkInterfaceInfo, networkInterfaces } from "node:os";
import { PROTOCOL_VERSION } from "@shared/ipc";
import { expect, it, vi } from "vitest";
import { connectClient } from "../../../tests/helpers/connectionClient";
import { home } from "../../../tests/helpers/connectionHome";
import { scratchDir } from "../../../tests/helpers/scratchDirs";

// The captain's ask: when this Mac gains or loses an address, keep the links
// that came in on an address that stays. A virtual machine's start adds a
// bridge address, as macOS's bridge100 does (192.168.64.1 is its first).
// Listening there must fail, so a device that came in on loopback stays
// connected through it.
const shown = vi.hoisted(() => ({ bridge: false }));
vi.mock("node:os", async (original) => {
  const os = await original<typeof import("node:os")>();
  const networkInterfaces = () => ({
    ...os.networkInterfaces(),
    ...(shown.bridge ? { bridge100: [bridge] } : {}),
  });
  return { ...os, networkInterfaces, default: { ...os, networkInterfaces } };
});

// A Mac running Docker Desktop or another virtual machine holds 192.168.64.1
// itself, and listening there succeeds, so the bridge takes the first address
// of that shape this computer does not hold. Read before the bridge is shown,
// `networkInterfaces` is still this computer's own.
const held = new Set(
  Object.values(networkInterfaces()).flatMap(
    (entries) => entries?.map(({ address }) => address) ?? [],
  ),
);
const free = Array.from({ length: 64 }, (_, step) => `192.168.${64 + step}.1`).find(
  (address) => !held.has(address),
);
if (!free) throw new Error("This computer holds every 192.168.64.1 to 192.168.127.1.");
const bridge: NetworkInterfaceInfo = {
  address: free,
  netmask: "255.255.255.0",
  family: "IPv4",
  mac: "be:d0:74:3a:91:64",
  internal: false,
  cidr: `${free}/24`,
};

it("keeps a device that came in on loopback while an address comes and goes", async () => {
  const problems: string[] = [];
  const at = await home({
    address: () => ["127.0.0.1", ...(shown.bridge ? [bridge.address] : [])],
    localDoor: scratchDir("keep-links-local-"),
    onProblem: (text) => problems.push(text),
  });
  const device = await connectClient(await at.join());
  let closed = false;
  void device.closed.then(() => {
    closed = true;
  });

  shown.bridge = true;
  at.link();
  await at.connection.settled();
  expect(problems.some((problem) => problem.startsWith("could not listen"))).toBe(true);
  expect(await device.invoke("inf:app:healthcheck", [])).toMatchObject({
    protocolVersion: PROTOCOL_VERSION,
  });

  shown.bridge = false;
  at.link();
  await at.connection.settled();
  expect(at.connection.listening()).toEqual([`127.0.0.1:${at.port}`]);
  expect(await device.invoke("inf:app:healthcheck", [])).toMatchObject({
    protocolVersion: PROTOCOL_VERSION,
  });
  expect(closed).toBe(false);
});
