import type {
  PanelKnowledgeDirectionRow,
  PanelKnowledgeDirections,
  PanelReads,
} from "@infinitary/contracts";
import { useEffect, useState } from "react";
import { appReadExecutor } from "../plugins/reads/appExecutor";

/**
 * What Settings → Knowledge reads (docs/knowledge.md, "Settings → Knowledge"):
 * the Knowledge panel's own reads, answered by the window's executor as a
 * panel's page is.
 */

function subscribe<T>(
  name: string,
  args: Record<string, unknown>,
  listener: (value: T) => void,
): () => void {
  return appReadExecutor().subscribe(name, args, {
    onValue: listener as (value: unknown) => void,
    onError: () => {},
  });
}

/** A panel's `reads`, answered by the window's own executor. */
export const knowledgeReads: PanelReads = {
  subscribe: ((name: string, second: unknown, third?: unknown) =>
    typeof third === "function"
      ? subscribe(name, second as Record<string, unknown>, third as (value: unknown) => void)
      : subscribe(name, {}, second as (value: unknown) => void)) as PanelReads["subscribe"],
};

/** A read held while its arguments stay the same; null arguments read nothing. */
export function useKnowledgeRead<T>(name: string, args: Record<string, unknown> | null): T | null {
  const key = args === null ? null : JSON.stringify(args);
  const [held, setHeld] = useState<{ key: string; value: T } | null>(null);
  useEffect(() => {
    if (key === null) return;
    return subscribe<T>(name, JSON.parse(key), (value) => setHeld({ key, value }));
  }, [name, key]);
  return held && held.key === key ? held.value : null;
}

export type AllDirections =
  | { state: "ready"; rows: PanelKnowledgeDirectionRow[]; total: number }
  | { state: "unavailable"; reason: string };

/**
 * Every rule `scope` and `query` find, across the read's pages of twenty:
 * the list groups them by who reads them, which a page of them cannot.
 * Null until every page has answered.
 */
export function useAllDirections(scope: string, query: string): AllDirections | null {
  const key = JSON.stringify({ scope, query });
  const [held, setHeld] = useState<{ key: string; value: AllDirections } | null>(null);
  useEffect(() => {
    const pages = new Map<number, PanelKnowledgeDirections>();
    const stops = new Map<number, () => void>();
    const settle = () => {
      const first = pages.get(0);
      if (!first) return;
      if (first.state !== "ready") {
        setHeld({ key, value: first });
        return;
      }
      const count = Math.max(1, Math.ceil(first.total / Math.max(1, first.rows.length)));
      for (let page = 1; page < count; page += 1) if (!stops.has(page)) read(page);
      const rows: PanelKnowledgeDirectionRow[] = [];
      for (let page = 0; page < count; page += 1) {
        const one = pages.get(page);
        if (one?.state !== "ready") return;
        rows.push(...one.rows);
      }
      setHeld({ key, value: { state: "ready", rows, total: first.total } });
    };
    const read = (page: number) => {
      stops.set(
        page,
        subscribe<PanelKnowledgeDirections>(
          "knowledge.directions",
          { scope, page, ...(query ? { query } : {}) },
          (value) => {
            pages.set(page, value);
            settle();
          },
        ),
      );
    };
    read(0);
    return () => {
      for (const stop of stops.values()) stop();
    };
  }, [key, scope, query]);
  return held && held.key === key ? held.value : null;
}
