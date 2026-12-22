import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { escapeHtml } from "@shared/cardBodyMarkup";
import * as m from "@shared/i18n/messages.generated";
import { loopbackReturn } from "@shared/signIns";

/**
 * A work computer's sign-in whose page sends the browser back to a loopback
 * address, as Codex's `localhost:1455` does (docs/helper.md, "Its own
 * sign-ins"). That address reaches the computer the browser runs on, not
 * the one whose sign-in waits, so while Settings shows the step this
 * computer listens at the same port of its own loopback addresses and
 * passes the whole address the browser came back to on as the step's
 * answer, the way a pasted one goes.
 *
 * It listens on loopback only, never on the network. The first address,
 * 127.0.0.1, decides: a port taken there belongs to the waiting sign-in
 * itself, when the window runs on that computer, or to another program,
 * and either way the step keeps asking for the address. Only GET at the
 * return's own path, with the sign-in's `state` where its link names one,
 * is passed on; anything else is turned away.
 */

export type ReturnCatch = {
  /** Sends the address the browser came back to as the step's answer. */
  pass: (address: string) => Promise<unknown>;
  /** The computer the answer goes to, as the browser's page names it. */
  who: string;
};

type Catching = { servers: Server[]; passing: boolean };

/** The loopback addresses a `localhost` return may reach, the deciding one first. */
const LOOPBACK = ["127.0.0.1", "::1"] as const;

export class SignInReturnCatches {
  private readonly catching = new Map<string, Catching>();

  /**
   * Listens for the return of `link`'s sign-in, by `key`, until it is passed
   * on or `end` is called; false when this computer cannot listen there.
   */
  async catch(key: string, link: string, to: ReturnCatch): Promise<boolean> {
    this.end(key);
    const back = loopbackReturn(link);
    if (back?.protocol !== "http:" || !back.port) return false;
    const state = new URL(link).searchParams.get("state");
    const catching: Catching = { servers: [], passing: false };
    this.catching.set(key, catching);
    const answer = (request: IncomingMessage, response: ServerResponse) => {
      const asked = new URL(request.url ?? "/", back.origin);
      if (
        request.method !== "GET" ||
        asked.pathname !== back.pathname ||
        (state !== null && asked.searchParams.get("state") !== state)
      ) {
        response.writeHead(404, { connection: "close" }).end();
        return;
      }
      if (catching.passing) {
        response.writeHead(409, { connection: "close" }).end();
        return;
      }
      catching.passing = true;
      void to.pass(`${back.origin}${asked.pathname}${asked.search}`).then(
        () => {
          // Ended only once the page is sent, so closing never cuts it short.
          page(response, 200, m.settingsDevicesSignInsReturnPassed({ who: to.who }), () => {
            if (this.catching.get(key) === catching) this.end(key);
          });
        },
        (refusal: unknown) => {
          // The browser may load the page again once the link is back.
          catching.passing = false;
          const why = refusal instanceof Error ? refusal.message : String(refusal);
          page(response, 502, m.settingsDevicesSignInsReturnNotPassed({ who: to.who, why }));
        },
      );
    };
    for (const host of LOOPBACK) {
      const server = createServer(answer);
      const listening = await listen(server, Number(back.port), host);
      if (this.catching.get(key) !== catching) {
        server.close();
        return false;
      }
      if (listening) catching.servers.push(server);
      else if (host === LOOPBACK[0]) {
        this.end(key);
        return false;
      }
    }
    return true;
  }

  end(key: string): void {
    const catching = this.catching.get(key);
    if (!catching) return;
    this.catching.delete(key);
    for (const server of catching.servers) {
      server.close();
      server.closeAllConnections();
    }
  }
}

function listen(server: Server, port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    // Kept after listening too: an error with no listener would end the app.
    server.on("error", () => resolve(false));
    server.listen(port, host, () => resolve(true));
  });
}

function page(response: ServerResponse, status: number, words: string, sent?: () => void): void {
  // i18n-exempt: a media type
  response.writeHead(status, { "content-type": "text/html; charset=utf-8", connection: "close" });
  response.end(
    `<!doctype html><meta charset="utf-8"><title>Infinitary</title><body style="font:15px system-ui;margin:3em">${escapeHtml(words)}</body>`,
    sent,
  );
}
