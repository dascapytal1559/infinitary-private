import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type LookupFunction, type Server } from "node:net";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { claimedPort } from "../../../tests/helpers/claimedPort";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { SSH_SERVER_AVAILABLE, startSshServer } from "../../../tests/helpers/sshServer";
import type { SshProgram } from "./ssh";

// The key read dials the port itself everywhere but on a Mac, so a test reads it as Linux does
// unless it names the system the read runs on.
const on = vi.hoisted(() => ({
  platform: "linux",
  keyscan: null as string | null,
  lookup: null as LookupFunction | null,
}));
vi.mock("../platform", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../platform")>()),
  hostPlatform: () => on.platform,
}));
vi.mock("./ssh", async (importOriginal) => {
  const ssh = await importOriginal<typeof import("./ssh")>();
  return {
    ...ssh,
    // The system the read runs on is pretended, the programs are this computer's own.
    systemSshTool: (name: Parameters<typeof ssh.systemSshTool>[0]) =>
      name === "ssh-keyscan" && on.keyscan ? on.keyscan : ssh.systemSshTool(name, process.platform),
  };
});

// The port probe's name lookup, through Node's own lookup option, so a test can make it slow.
vi.mock("node:net", async (importOriginal) => {
  const net = await importOriginal<typeof import("node:net")>();
  return {
    ...net,
    createConnection: (options: import("node:net").NetConnectOpts) =>
      net.createConnection(on.lookup ? { ...options, lookup: on.lookup } : options),
  };
});

const { readHostKey, readOwnHostKey, SCAN_TIMEOUT_MS } = await import("./hostKey");
const { runSsh, SSH_FAILED, SshMaster, systemSshTool } = await import("./ssh");

const servers: Server[] = [];
const sshServers: { stop: () => Promise<void> }[] = [];
afterEach(async () => {
  await Promise.all(sshServers.splice(0).map((server) => server.stop()));
  vi.useRealTimers();
  for (const server of servers.splice(0)) server.close();
  on.platform = "linux";
  on.keyscan = null;
  on.lookup = null;
});

/** A port on this computer's loopback where something takes the connection and closes it, sending no SSH key. */
async function notSsh(): Promise<number> {
  const server = createServer((socket) => {
    // The read closes its end once it has its answer, which can reset this side mid-write.
    socket.on("error", () => {});
    socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const at = server.address();
  if (!at || typeof at === "string") throw new Error("no port");
  return at.port;
}

/** An ssh-keyscan that reads no key and says nothing, so the read asks the port itself. */
function keyscanReadingNoKey(): string {
  const keyscan = join(scratchDir("infinitary-keyscan-"), "ssh-keyscan");
  writeFileSync(keyscan, "#!/bin/sh\nexit 1\n");
  chmodSync(keyscan, 0o755);
  return keyscan;
}

/** A name lookup that answers only after the port probe's three seconds have passed. */
function slowLookup(answer: { address: string } | { code: string }): LookupFunction {
  return (hostname, _options, callback) => {
    setTimeout(() => {
      if ("address" in answer) callback(null, answer.address, 4);
      else
        callback(
          Object.assign(new Error(`getaddrinfo ${answer.code} ${hostname}`), {
            code: answer.code,
          }),
          "",
          4,
        );
    }, 3_500);
  };
}

// INF-6043's change 5: "Could not reach" names the step and port that failed. A Windows
// user's add stopped at the key read with something at port 22 that sent no key.
describe("reading a computer's SSH key", () => {
  it("says the port it read at and that something answered there with no SSH key", async () => {
    const port = await notSsh();
    expect(await readOwnHostKey("127.0.0.1", port)).toEqual({
      refusal: "unreachable",
      reach: { step: "key", port, answered: true },
    });
  });
  // INF-6336: on GitHub's macOS 15 Mac, a Mac's ssh-keyscan read a refused port and said nothing,
  // since its wait can report the refusal as a hang-up, which it ends on without a word
  // (OpenSSH 9.9's ssh-keyscan.c, conloop). The add then said the Mac could not be reached
  // instead of that Remote Login is off there.
  it.skipIf(process.platform === "win32")(
    "on a Mac, says Remote Login is off at a refused port even when ssh-keyscan says nothing",
    async () => {
      on.platform = "darwin";
      on.keyscan = join(scratchDir("infinitary-keyscan-"), "ssh-keyscan");
      writeFileSync(on.keyscan, "#!/bin/sh\nexit 1\n");
      chmodSync(on.keyscan, 0o755);
      expect(await readOwnHostKey("127.0.0.1", await claimedPort())).toEqual({
        refusal: "remote-login-off",
      });
    },
  );

  // A runner's slow lookup of sam@no-such-mac.invalid outlasted the probe's three seconds,
  // which also counted the lookup, so the add said nothing answered at the port. The first two
  // wait out those three seconds on the real clock.
  it.skipIf(process.platform === "win32")(
    "says it could not read the key, not that nothing answered, when the name is slow to find no address",
    { timeout: 15_000 },
    async () => {
      on.keyscan = keyscanReadingNoKey();
      on.lookup = slowLookup({ code: "ENOTFOUND" });
      expect(await readOwnHostKey("no-such-mac.invalid", 22399)).toEqual({
        refusal: "unreachable",
        reach: { step: "key", port: 22399 },
      });
    },
  );
  it.skipIf(process.platform === "win32")(
    "still waits at the port once a slow name lookup finds its address",
    { timeout: 15_000 },
    async () => {
      const port = await notSsh();
      on.keyscan = keyscanReadingNoKey();
      on.lookup = slowLookup({ address: "127.0.0.1" });
      expect(await readOwnHostKey("slow-to-find.example", port)).toEqual({
        refusal: "unreachable",
        reach: { step: "key", port, answered: true },
      });
    },
  );
  it.skipIf(process.platform === "win32")(
    "ends a name lookup that never answers by its own wait, saying nothing of the port",
    async () => {
      on.keyscan = keyscanReadingNoKey();
      let asked!: () => void;
      const lookedUp = new Promise<void>((resolve) => {
        asked = resolve;
      });
      on.lookup = () => asked();
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const read = readOwnHostKey("never-answers.example", 22399);
      await lookedUp;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(await read).toEqual({ refusal: "unreachable", reach: { step: "key", port: 22399 } });
    },
  );

  // Outside issue #735: a Windows PC joining a Mac by its address over a network said
  // "Something answered ... but sent no SSH key". Windows' ssh-keyscan.exe 9.5 sleeps its whole
  // -T 15 wait whenever the connect is not done at its first look, then stops at the key
  // exchange an OpenSSH 8.5+ server picks, just after the read's own 15-second stop (INF-12074).
  it.runIf(SSH_SERVER_AVAILABLE)(
    "on Windows, reads the key with the system ssh and never waits on ssh-keyscan",
    { timeout: 30_000 },
    async () => {
      on.platform = "win32";
      on.keyscan = join(scratchDir("infinitary-keyscan-"), "ssh-keyscan");
      writeFileSync(
        on.keyscan,
        "#!/bin/sh\nsleep 16\necho 'choose_kex: unsupported KEX method sntrup761x25519-sha512@openssh.com' >&2\nexit 255\n",
      );
      chmodSync(on.keyscan, 0o755);
      const server = await startSshServer();
      sshServers.push(server);
      // The server's own key, as the person's known hosts would hold it.
      server.knownHosts("known");
      const [, type, publicKey] = readFileSync(server.knownHostsFile, "utf8").trim().split(/\s+/);
      const started = Date.now();
      expect(await readOwnHostKey("127.0.0.1", server.port)).toMatchObject({ type, publicKey });
      expect(Date.now() - started).toBeLessThan(15_000);
    },
  );
  // The system ssh's known-hosts files sit in the temporary folder, which on a Windows PC is under
  // the person's own folder, and a person's name often holds a space.
  it.runIf(SSH_SERVER_AVAILABLE)(
    "on Windows, reads the key with the system ssh where the temporary folder's path holds a space",
    { timeout: 30_000 },
    async () => {
      on.platform = "win32";
      const server = await startSshServer();
      sshServers.push(server);
      server.knownHosts("known");
      const [, type, publicKey] = readFileSync(server.knownHostsFile, "utf8").trim().split(/\s+/);
      const spaced = join(scratchDir("infinitary-host-key-temp-"), "Jane Doe");
      mkdirSync(spaced);
      vi.stubEnv("TMPDIR", spaced);
      try {
        expect(await readOwnHostKey("127.0.0.1", server.port)).toMatchObject({ type, publicKey });
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );
  // The refusal words stay those the port probe gives: the system ssh alone tells neither case.
  it("on Windows, still says something answered with no key, and SSH off at a refused port", async () => {
    on.platform = "win32";
    const port = await notSsh();
    expect(await readOwnHostKey("127.0.0.1", port)).toEqual({
      refusal: "unreachable",
      reach: { step: "key", port, answered: true },
    });
    expect(await readOwnHostKey("127.0.0.1", await claimedPort())).toEqual({
      refusal: "remote-login-off",
    });
  });
});

/**
 * Joining a computer by its address always ends in an answer, and leaves nothing of its own
 * running (INF-1377). A ProxyCommand that starts a program of its own left it running with ssh's
 * output open once ssh was stopped, and each step waited for that program: the window said it was
 * reaching the computer, with no warning and no Cancel. The system's own ssh runs through such a
 * proxy here; the program ignores the signals ssh and the first stop send, as one started with
 * nohup ignores a hangup. The steps' limits run on this process's clock, moved once the program
 * runs.
 */
describe.skipIf(process.platform === "win32")("an ssh whose proxy started a program", () => {
  const LIMIT_MS = 15_000;
  const address = "sam@behind-a-proxy.invalid";
  const proxies: StuckProxy[] = [];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    for (const proxy of proxies.splice(0))
      for (const pid of proxy.running()) process.kill(pid, "SIGKILL");
  });

  type StuckProxy = {
    ssh: SshProgram;
    /** Resolves once ssh, its proxy and the proxy's program all run; rejects after 10 seconds. */
    started: () => Promise<void>;
    /** Those of the three still running, read by number and by this proxy's own folder. */
    running: () => number[];
    /** Resolves once ssh and its proxy have ended by themselves and the program still runs. */
    onlyProgram: () => Promise<void>;
    ended: () => Promise<void>;
  };

  /** Every line of `proxy` runs in the proxy's shell once its program has started. */
  function stuckProxy({
    ignoresStop = false,
    ownGroup = false,
    program = "&",
    proxy: after = ["wait"],
    ssh: { program: ssh, args } = { program: systemSshTool("ssh"), args: ["-F", "/dev/null"] },
  }: {
    ignoresStop?: boolean;
    /** Whether the proxy's program leaves ssh's process group. */
    ownGroup?: boolean;
    /** How the proxy's shell starts its program. */
    program?: string;
    proxy?: string[];
    ssh?: SshProgram;
  } = {}): StuckProxy {
    const dir = scratchDir("infinitary-stuck-proxy-");
    const file = (name: string) => join(dir, name);
    writeFileSync(
      file("program.sh"),
      "trap '' TERM HUP\ni=0\nwhile [ $i -lt 60 ]; do sleep 1; i=$((i + 1)); done\n",
    );
    writeFileSync(
      file("proxy.sh"),
      [
        ...(ownGroup ? ["set -m"] : []),
        `/bin/sh '${file("program.sh")}' ${program}`,
        // The shell's parent is ssh, which starts it with exec.
        `echo "$PPID $$ $!" > '${file("pids.new")}'`,
        `mv '${file("pids.new")}' '${file("pids")}'`,
        ...after,
        "",
      ].join("\n"),
    );
    const settings = [...args, "-o", `ProxyCommand=/bin/sh '${file("proxy.sh")}'`];
    const pids = () =>
      existsSync(file("pids")) ? readFileSync(file("pids"), "utf8").trim().split(" ") : [];
    const running = () =>
      pids()
        .filter((pid) =>
          spawnSync("ps", ["-ww", "-o", "args=", "-p", pid], { encoding: "utf8" }).stdout.includes(
            dir,
          ),
        )
        .map(Number);
    // setInterval stays on the real clock, which the steps' own limits do not run on.
    const until = (what: string, met: () => boolean) =>
      new Promise<void>((resolve, reject) => {
        let looks = 0;
        const look = setInterval(() => {
          looks += 1;
          if (!met() && looks < 200) return;
          clearInterval(look);
          if (met()) resolve();
          else reject(new Error(`${what}; running: ${running().join(", ") || "none"}`));
        }, 50);
      });
    const proxy: StuckProxy = {
      ssh: ignoresStop
        ? {
            program: "/bin/sh",
            args: ["-c", `trap '' TERM; exec "$0" "$@"`, ssh, ...settings],
          }
        : { program: ssh, args: settings },
      started: () =>
        until("ssh, its proxy and its program did not start", () => running().length === 3),
      running,
      onlyProgram: () =>
        until(
          "ssh and its proxy did not end, or their program did",
          () => pids().length === 3 && running().join() === pids()[2],
        ),
      ended: () => until("the stopped ssh left a program running", () => running().length === 0),
    };
    proxies.push(proxy);
    return proxy;
  }

  it("ends reading the key at its limit, as unreachable", async () => {
    const proxy = stuckProxy();
    const read = readHostKey(proxy.ssh, address);
    await proxy.started();
    await vi.advanceTimersByTimeAsync(SCAN_TIMEOUT_MS);
    expect(await read).toEqual({ refusal: "unreachable" });
    await proxy.ended();
  });

  // An ssh started with the stop signal ignored keeps ignoring it, and only a kill ends it.
  it("ends reading the key when ssh does not answer the stop", async () => {
    const proxy = stuckProxy({ ignoresStop: true });
    const read = readHostKey(proxy.ssh, address);
    await proxy.started();
    await vi.advanceTimersByTimeAsync(SCAN_TIMEOUT_MS + 2_000);
    expect(await read).toEqual({ refusal: "unreachable" });
    await proxy.ended();
  });

  it("ends a sign-in at its limit", async () => {
    const proxy = stuckProxy();
    const signIn = runSsh({ ssh: proxy.ssh, address, command: ["true"], timeoutMs: LIMIT_MS });
    await proxy.started();
    await vi.advanceTimersByTimeAsync(LIMIT_MS);
    expect(await signIn).toMatchObject({ stopped: "timeout" });
    await proxy.ended();
  });

  it("ends a sign-in when remote access is turned off", async () => {
    const proxy = stuckProxy();
    const access = new AbortController();
    const ssh = { ...proxy.ssh, remoteAccessSignal: () => access.signal };
    const signIn = runSsh({ ssh, address, command: ["true"] });
    await proxy.started();
    access.abort();
    expect(await signIn).toMatchObject({ code: SSH_FAILED });
    await proxy.ended();
  });

  // Its stop takes over a second of its own waits, on the real clock.
  it("ends the app's own kept connection when it is stopped", { timeout: 30_000 }, async () => {
    vi.useRealTimers();
    const proxy = stuckProxy();
    const master = new SshMaster({ ssh: proxy.ssh, address, command: ["true"], onLine: () => {} });
    await proxy.started();
    await master.stop(0);
    expect(master.alive()).toBe(false);
    await proxy.ended();
  });

  // Such a program holds none of ssh's output, so nothing but the group says it is still there.
  it.runIf(SSH_SERVER_AVAILABLE).each([
    { ends: "its input ends", command: ["cat"], graceMs: 10_000, code: 0 },
    {
      ends: "it is asked to on its control socket",
      command: ["sleep", "60"],
      graceMs: 0,
      code: 255,
    },
  ])(
    "ends a quiet program of the proxy's when a kept connection stops as $ends",
    { timeout: 30_000 },
    async ({ command, graceMs, code }) => {
      vi.useRealTimers();
      const server = await startSshServer();
      sshServers.push(server);
      const relay = join(scratchDir("infinitary-relay-"), "relay.cjs");
      writeFileSync(
        relay,
        `const to = require("node:net").connect(${server.port}, "127.0.0.1");
process.stdin.pipe(to).pipe(process.stdout);
`,
      );
      const proxy = stuckProxy({
        program: "< /dev/null > /dev/null 2>&1 &",
        proxy: [`'${process.execPath}' '${relay}'`],
        ssh: server.ssh(),
      });
      let connected = () => {};
      const connecting = new Promise<void>((resolve) => {
        connected = resolve;
      });
      const master = new SshMaster({
        ssh: proxy.ssh,
        address: server.address,
        command: ["/bin/sh", "-c", `echo connected; exec ${command.join(" ")}`],
        onLine: () => connected(),
      });
      await connecting;
      await proxy.started();
      // A stop signal would answer no code at all.
      expect(await master.stop(graceMs)).toMatchObject({ code });
      await proxy.ended();
    },
  );

  // Once ssh and its group are gone, the system may give the group's number to a stranger's.
  it.each(["its time limit passes", "remote access is turned off"])(
    "signals nothing when %s after ssh ended by itself",
    async (then) => {
      const proxy = stuckProxy({
        // It keeps ssh's own output alone, not the connection, so ssh sees the connection close.
        program: "< /dev/null > /dev/null &",
        proxy: ["exit 1"],
        ownGroup: true,
      });
      const access = new AbortController();
      const ssh = { ...proxy.ssh, remoteAccessSignal: () => access.signal };
      const signIn = runSsh({ ssh, address, command: ["true"], timeoutMs: LIMIT_MS });
      await proxy.onlyProgram();
      const kill = vi.spyOn(process, "kill");
      try {
        if (then === "its time limit passes") await vi.advanceTimersByTimeAsync(LIMIT_MS);
        else access.abort();
        expect(await signIn).toMatchObject({ code: SSH_FAILED });
        expect(kill).not.toHaveBeenCalled();
      } finally {
        kill.mockRestore();
      }
    },
  );

  describe("where Windows gave ssh no job of its own", () => {
    beforeEach(() => {
      on.platform = "win32";
    });
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    /** A `taskkill` that runs `lines`, called as Windows' own: `/F /T /PID <number>`. */
    function taskkill(...lines: string[]): void {
      const root = scratchDir("infinitary-system-root-");
      mkdirSync(join(root, "System32"));
      const file = join(root, "System32", "taskkill.exe");
      writeFileSync(file, ["#!/bin/sh", ...lines, ""].join("\n"));
      chmodSync(file, 0o755);
      vi.stubEnv("SystemRoot", root);
    }

    it("ends ssh itself when the tree could not be ended", async () => {
      taskkill("exit 1");
      const proxy = stuckProxy();
      const signIn = runSsh({ ssh: proxy.ssh, address, command: ["true"], timeoutMs: LIMIT_MS });
      await proxy.started();
      await vi.advanceTimersByTimeAsync(LIMIT_MS);
      expect(await signIn).toMatchObject({ stopped: "timeout" });
    });

    // As Windows' own does, this one finds the tree from its root alone.
    it("ends the tree while ssh still runs when remote access is turned off", async () => {
      taskkill(
        'kill -0 "$4" || exit 128',
        'tree() { for child in $(pgrep -P "$1"); do tree "$child"; done; kill -KILL "$1"; }',
        'tree "$4"',
      );
      const proxy = stuckProxy();
      const access = new AbortController();
      const ssh = { ...proxy.ssh, remoteAccessSignal: () => access.signal };
      const signIn = runSsh({ ssh, address, command: ["true"] });
      await proxy.started();
      access.abort();
      expect(await signIn).toMatchObject({ code: SSH_FAILED });
      await proxy.ended();
    });
  });
});
