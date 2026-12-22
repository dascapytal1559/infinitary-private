import { createServer, request, type Server } from "node:http";
import * as m from "@shared/i18n/messages.generated";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SignInReturnCatches } from "./signInReturnCatches";

/**
 * Upstream issue #1021: a work computer's Codex sign-in sends the browser
 * back to `localhost:1455`, which on the computer the browser runs on
 * reaches nothing, so the address had to be pasted back. The computer whose
 * window shows the step catches that return itself and passes it on as the
 * step's answer (docs/helper.md, "Its own sign-ins").
 *
 * The links are shaped as Pi 1.10's Codex and OpenRouter flows build them,
 * at a free port in place of Codex's fixed 1455, which another run may hold.
 */

const STATE = "8f1c2e9a7b3d4f60a1b2c3d4e5f60718";

function codexLink(port: number): string {
  const url = new URL("https://auth.openai.com/oauth/authorize");
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", "app_EMoamEEZ73f0CkXaXp7hrann");
  url.searchParams.set("redirect_uri", `http://localhost:${port}/auth/callback`);
  url.searchParams.set("scope", "openid profile email offline_access");
  url.searchParams.set("code_challenge", "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", STATE);
  return url.toString();
}

function openRouterLink(port: number, path: string): string {
  const url = new URL("https://openrouter.ai/auth");
  url.searchParams.set("callback_url", `http://127.0.0.1:${port}${path}`);
  url.searchParams.set("code_challenge", "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

/** What a browser on this computer gets back from an address. */
function visit(
  address: string,
  method = "GET",
): Promise<{ status: number; page: string } | "refused"> {
  return new Promise((resolve) => {
    const asked = request(address, { method }, (response) => {
      let page = "";
      response.setEncoding("utf8");
      response.on("data", (chunk: string) => {
        page += chunk;
      });
      response.on("end", () => resolve({ status: response.statusCode ?? 0, page }));
    });
    asked.on("error", () => resolve("refused"));
    asked.end();
  });
}

function listenOn(port: number, host: string): Promise<Server | null> {
  const server = createServer((_request, response) => response.end());
  return new Promise((resolve) => {
    server.once("error", () => resolve(null));
    server.listen(port, host, () => resolve(server));
  });
}

const held: Server[] = [];
const catches = new SignInReturnCatches();
afterEach(() => {
  catches.end("sign-in");
  for (const server of held.splice(0)) server.close();
});

/** Whether this computer has an IPv6 loopback address at all, as a container may not. */
async function hasV6Loopback(): Promise<boolean> {
  const server = await listenOn(0, "::1");
  if (!server) return false;
  await new Promise((resolve) => server.close(resolve));
  return true;
}

async function freePort(): Promise<number> {
  const server = await listenOn(0, "127.0.0.1");
  const address = server?.address();
  if (!server || !address || typeof address === "string") throw new Error("no free port");
  await new Promise((resolve) => server.close(resolve));
  return address.port;
}

describe("a work computer's sign-in return caught on this computer", () => {
  it("passes the whole address the browser comes back to on, once, and lets go of the port", async () => {
    const port = await freePort();
    const passed: string[] = [];
    const catching = await catches.catch("sign-in", codexLink(port), {
      who: "Mac mini",
      pass: async (address) => passed.push(address),
    });
    expect(catching).toBe(true);

    const endsOn = `http://localhost:${port}/auth/callback?code=ac.e2e-7731&scope=openid&state=${STATE}`;
    const back = await visit(endsOn);
    expect(back).toMatchObject({ status: 200 });
    expect(back !== "refused" && back.page).toContain(
      m.settingsDevicesSignInsReturnPassed({ who: "Mac mini" }),
    );
    expect(passed).toEqual([endsOn]);
    // It lets go once the page is sent, which the browser may read first.
    await vi.waitFor(async () => expect(await visit(endsOn)).toBe("refused"));
  });

  it("turns away a return that is not this sign-in's and passes nothing on", async () => {
    const port = await freePort();
    const path = "/oauth/callback/5b0f6c1e-0d0a-4c51-9a55-2f7f3c1d8e21";
    const passed: string[] = [];
    await catches.catch("sign-in", codexLink(port), {
      who: "Mac mini",
      pass: async (address) => passed.push(address),
    });
    const base = `http://localhost:${port}`;
    expect(await visit(`${base}/auth/callback?code=ac.other&state=another-sign-in`)).toMatchObject({
      status: 404,
    });
    expect(await visit(`${base}/auth/callback?code=ac.other`)).toMatchObject({ status: 404 });
    expect(await visit(`${base}${path}?code=ac.other&state=${STATE}`)).toMatchObject({
      status: 404,
    });
    expect(await visit(`${base}/auth/callback?code=ac.other&state=${STATE}`, "POST")).toMatchObject(
      { status: 404 },
    );
    expect(passed).toEqual([]);
  });

  it("catches OpenRouter's return, which names no state, at its own path", async () => {
    const port = await freePort();
    const path = "/oauth/callback/5b0f6c1e-0d0a-4c51-9a55-2f7f3c1d8e21";
    const passed: string[] = [];
    await catches.catch("sign-in", openRouterLink(port, path), {
      who: "Mac mini",
      pass: async (address) => passed.push(address),
    });
    expect(await visit(`http://127.0.0.1:${port}/oauth/callback/other?code=x`)).toMatchObject({
      status: 404,
    });
    const endsOn = `http://127.0.0.1:${port}${path}?code=or-e2e-7731`;
    expect(await visit(endsOn)).toMatchObject({ status: 200 });
    expect(passed).toEqual([endsOn]);
  });

  it("keeps listening after a refused pass, so the browser can come back again", async () => {
    const port = await freePort();
    let refuse = true;
    const passed: string[] = [];
    await catches.catch("sign-in", codexLink(port), {
      who: "Mac mini",
      pass: async (address) => {
        if (refuse) throw new Error("Mac mini is out of reach.");
        passed.push(address);
      },
    });
    const endsOn = `http://localhost:${port}/auth/callback?code=ac.e2e-7731&state=${STATE}`;
    const lost = await visit(endsOn);
    expect(lost).toMatchObject({ status: 502 });
    expect(lost !== "refused" && lost.page).toContain("Mac mini is out of reach.");
    refuse = false;
    expect(await visit(endsOn)).toMatchObject({ status: 200 });
    expect(passed).toEqual([endsOn]);
  });

  it("leaves the step asking for the address when another program holds the port on 127.0.0.1", async () => {
    const port = await freePort();
    const other = await listenOn(port, "127.0.0.1");
    if (!other) throw new Error("could not hold the port");
    held.push(other);
    const catching = await catches.catch("sign-in", codexLink(port), {
      who: "Mac mini",
      pass: async () => {},
    });
    expect(catching).toBe(false);
    // Nor did it take ::1, where a browser asking localhost may go first.
    const v6 = await listenOn(port, "::1");
    if (v6) held.push(v6);
    expect(v6 !== null || !(await hasV6Loopback())).toBe(true);
  });

  it("lets go of the port when the step goes", async () => {
    const port = await freePort();
    await catches.catch("sign-in", codexLink(port), { who: "Mac mini", pass: async () => {} });
    catches.end("sign-in");
    expect(await visit(`http://127.0.0.1:${port}/auth/callback?state=${STATE}`)).toBe("refused");
  });
});
