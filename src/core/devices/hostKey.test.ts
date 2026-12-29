import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type LookupFunction, type Server } from "node:net";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { claimedPort } from "../../../tests/helpers/claimedPort";
import { plainPath, scratchDir, socketScratchDir } from "../../../tests/helpers/scratchDirs";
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
const { placeOwnKey } = await import("./sshPassword");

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
 * Joining a computer by its address always ends in an answer (INF-1377). A ProxyCommand that
 * starts a program of its own leaves it running with ssh's output open once ssh is stopped, and
 * each step waited for that program: the window said it was reaching the computer, with no warning
 * and no Cancel. The system's own ssh runs through such a proxy here; the program ignores the
 * signals ssh sends, as one started with nohup ignores a hangup. The steps' limits run on this
 * process's clock, moved once the program runs.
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
  };

  function stuckProxy({
    ignoresStop = false,
    program = "&",
    after = "wait",
  }: {
    ignoresStop?: boolean;
    /** How the proxy's shell starts its program. */
    program?: string;
    /** What the proxy's shell does once its program runs. */
    after?: string;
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
        `/bin/sh '${file("program.sh")}' ${program}`,
        // The shell's parent is ssh, which starts it with exec.
        `echo "$PPID $$ $!" > '${file("pids.new")}'`,
        `mv '${file("pids.new")}' '${file("pids")}'`,
        after,
        "",
      ].join("\n"),
    );
    const ssh = systemSshTool("ssh");
    const settings = ["-F", "/dev/null", "-o", `ProxyCommand=/bin/sh '${file("proxy.sh")}'`];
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
  });

  // An ssh started with the stop signal ignored keeps ignoring it, and only a kill ends it.
  it("ends reading the key when ssh does not answer the stop", async () => {
    const proxy = stuckProxy({ ignoresStop: true });
    const read = readHostKey(proxy.ssh, address);
    await proxy.started();
    await vi.advanceTimersByTimeAsync(SCAN_TIMEOUT_MS + 2_000);
    expect(await read).toEqual({ refusal: "unreachable" });
  });

  it("ends a sign-in at its limit", async () => {
    const proxy = stuckProxy();
    const signIn = runSsh({ ssh: proxy.ssh, address, command: ["true"], timeoutMs: LIMIT_MS });
    await proxy.started();
    await vi.advanceTimersByTimeAsync(LIMIT_MS);
    expect(await signIn).toMatchObject({ stopped: "timeout" });
  });

  it("ends a sign-in at its limit when ssh had already ended by itself", async () => {
    // The program keeps ssh's own output alone, not the connection, so ssh sees that close.
    const proxy = stuckProxy({ program: "< /dev/null > /dev/null &", after: "exit 1" });
    const signIn = runSsh({ ssh: proxy.ssh, address, command: ["true"], timeoutMs: LIMIT_MS });
    await proxy.onlyProgram();
    await vi.advanceTimersByTimeAsync(LIMIT_MS);
    expect(await signIn).toMatchObject({ code: SSH_FAILED });
  });

  it("ends a sign-in with a password at its limit", async () => {
    const proxy = stuckProxy();
    const placing = placeOwnKey({
      ssh: proxy.ssh,
      address,
      trusted: ["-o", "StrictHostKeyChecking=yes"],
      methods: null,
      publicLine: "ssh-ed25519 AAAA firstmate",
      password: Buffer.from("never asked for"),
      timeoutMs: LIMIT_MS,
    });
    await proxy.started();
    await vi.advanceTimersByTimeAsync(LIMIT_MS);
    expect(await placing).toHaveProperty("refusal");
  });

  // Its stop takes over a second of its own waits, on the real clock.
  it("ends the app's own kept connection when it is stopped", { timeout: 30_000 }, async () => {
    vi.useRealTimers();
    const proxy = stuckProxy();
    const master = new SshMaster({ ssh: proxy.ssh, address, command: ["true"], onLine: () => {} });
    await proxy.started();
    await master.stop(0);
    expect(master.alive()).toBe(false);
  });
});

/**
 * A connection the person's own SSH settings share outlives every stop of the app's (INF-1439).
 * The ssh the app starts opens it, to a jump host reached through a ProxyCommand; it detaches from
 * that ssh, and the proxy it runs through does not, so ending ssh's process group cut it under the
 * person's own sessions.
 */
describe.skipIf(!SSH_SERVER_AVAILABLE)("a shared connection to a jump host", () => {
  const closing: (() => void)[] = [];
  afterEach(() => {
    for (const close of closing.splice(0)) close();
  });

  /** Settings that reach `inner` through `jump`, whose connection they share. */
  async function sharedJump(): Promise<{ ssh: SshProgram; stillCarries: () => string }> {
    const server = await startSshServer();
    sshServers.push(server);
    const dir = scratchDir("infinitary-shared-jump-");
    const relay = join(dir, "relay.cjs");
    writeFileSync(
      relay,
      `const to = require("node:net").connect(${server.port}, "127.0.0.1");
process.stdin.pipe(to).pipe(process.stdout);
`,
    );
    const { program, args } = server.ssh();
    // ssh writes this path bare into the ssh it starts for a ProxyJump.
    const settings = plainPath(join(dir, "ssh_config"));
    writeFileSync(
      settings,
      [
        "Host jump",
        "  HostName 127.0.0.1",
        `  ProxyCommand '${process.execPath}' '${relay}'`,
        "  ControlMaster auto",
        `  ControlPath ${join(socketScratchDir("fm-j-"), "shared")}`,
        "  ControlPersist yes",
        "Host inner",
        "  HostName 127.0.0.1",
        "  ProxyJump jump",
        "Host *",
        `  Include "${args[1]}"`,
        "",
      ].join("\n"),
    );
    const overShared = (...words: string[]) =>
      spawnSync(
        program,
        ["-F", settings, "-o", "ControlMaster=no", "-o", "ProxyCommand=/usr/bin/false", ...words],
        { encoding: "utf8", timeout: 10_000 },
      ).stdout;
    closing.push(() => overShared("-O", "exit", "jump"));
    return {
      ssh: { program, args: ["-F", settings] },
      stillCarries: () => overShared("jump", "echo still shared").trim(),
    };
  }

  /** Resolves once the command the app runs on `inner` has written a line there. */
  function connection(): { onLine: () => boolean; made: Promise<void> } {
    let connected = () => {};
    const made = new Promise<void>((resolve) => {
      connected = resolve;
    });
    const onLine = () => {
      connected();
      return true;
    };
    return { onLine, made };
  }
  // It writes on, so it ends within a second of its connection, which a silent one would outlive.
  const command = ["/bin/sh", "-c", "while echo connected; do sleep 1; done"];

  it.each(["its limit passes", "remote access is turned off"])(
    "carries on when a sign-in is stopped as %s",
    { timeout: 30_000 },
    async (why) => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const jump = await sharedJump();
      const { onLine, made } = connection();
      const access = new AbortController();
      const signIn = runSsh({
        ssh: { ...jump.ssh, remoteAccessSignal: () => access.signal },
        address: "inner",
        command,
        timeoutMs: 15_000,
        onLine,
      });
      await made;
      if (why === "its limit passes") await vi.advanceTimersByTimeAsync(15_000);
      else access.abort();
      await signIn;
      expect(jump.stillCarries()).toBe("still shared");
    },
  );

  it("carries on when the app's own kept connection is stopped", { timeout: 30_000 }, async () => {
    const jump = await sharedJump();
    const { onLine, made } = connection();
    const master = new SshMaster({ ssh: jump.ssh, address: "inner", command, onLine });
    await made;
    await master.stop(0);
    expect(jump.stillCarries()).toBe("still shared");
  });
});
