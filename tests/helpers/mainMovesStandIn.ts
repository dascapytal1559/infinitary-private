import type { IncomingMessage, ServerResponse } from "node:http";

/** When this check's run was created, and main's moves, oldest first, as GitHub's activity record gives them. */
export type MainMoves = {
  created_at: string;
  moves: { before: string; after: string; timestamp: string }[];
  refuseFirst?: number;
};

/**
 * Answers, for the change-base step's stand-in of GitHub, when this check's own run was created and
 * how main moved; false for any other request.
 */
export function answeredOfMain(
  request: IncomingMessage,
  response: ServerResponse,
  {
    repository,
    ownRun,
    main,
    askedOfMain,
  }: {
    repository: string;
    ownRun: string;
    main: MainMoves;
    askedOfMain: { path: string; authorization?: string }[];
  },
): boolean {
  const path = request.url ?? "";
  const isOwnRun = path === ownRun;
  if (!isOwnRun && !path.startsWith(`/repos/${repository}/activity?`)) return false;
  askedOfMain.push({ path, authorization: request.headers.authorization });
  if (main.refuseFirst && askedOfMain.length <= main.refuseFirst) {
    response.writeHead(502).end();
    return true;
  }
  if (isOwnRun) {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ created_at: main.created_at }));
    return true;
  }
  const query = new URL(path, "http://x").searchParams;
  const from = Number(query.get("after") ?? "0");
  const to = from + Number(query.get("per_page"));
  const newestFirst = query.get("ref") === "refs/heads/main" ? main.moves.toReversed() : [];
  const next = `http://${request.headers.host}${path.replace(/&after=.*/, "")}&after=${to}`;
  response.writeHead(200, {
    "content-type": "application/json",
    ...(newestFirst.length > to ? { link: `<${next}>; rel="next"` } : {}),
  });
  response.end(JSON.stringify(newestFirst.slice(from, to)));
  return true;
}
