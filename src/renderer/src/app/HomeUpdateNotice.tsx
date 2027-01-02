import { FACT_GAP } from "@shared/factGap";
import * as m from "@shared/i18n/messages.generated";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { Button, IconButton, MicroLabel } from "../design";
import { useMinute } from "../design/core/useMinute";
import { focusWithRing } from "../design/focus";
import { usePopoverPresence } from "../design/motion";
import type { ViewMac } from "../devices/viewWords";
import {
  homeChannelName,
  homeFollowerView,
  homeNoticeParts,
  homeUpdateMoves,
  homeUpdateView,
} from "../settings/homeUpdateWords";
import { WorkingButton } from "../settings/PressedButton";
import { SettingError } from "../settings/settingRows";
import { ForkStepPart } from "./ForkUpdatePart";
import type { ForkPartAction } from "./forkStep";
import { homeForkStep } from "./homeForkStep";
import {
  askHomeUpdate,
  cancelHomeRestart,
  checkHomeUpdate,
  heardHomeUpdate,
  installHomeVersion,
  readHomeUpdate,
  showHomeChanges,
  useFollowersMoving,
  useHomeUpdateState,
} from "./homeUpdateState";
import { useCommandKeys } from "./keyHints";
import { useShellStore } from "./store";
import { setUpdateNoticeOpen as setOpen, useUpdateState } from "./updateState";

/** How often the notice reads the first mate's computer's update while nothing moves: as the quiet notice reads its own. */
const READ_EVERY_MS = 60 * 60 * 1000;
/** A build of the fork follows its branch, which that computer reads again each minute, as its own notice does. */
const READ_FORK_EVERY_MS = 60 * 1000;
/** While a Restart to latest there moves on by itself. */
const READ_MOVING_EVERY_MS = 3 * 1000;

/**
 * The top-right update notice on a window that controls another
 * (INF-14651's plan): it shows the first mate's computer's update, the
 * same line and buttons as its row in Settings → General, and this
 * computer's own step only when it needs the person. Update opens that row,
 * which reads that computer again and asks first. A build of the fork there
 * draws the fork's graph, whose Restart to latest opens the row the same way.
 */
export function HomeUpdateIndicator({ mac }: { mac: ViewMac }) {
  const update = useHomeUpdateState((state) => state.update);
  const checking = useHomeUpdateState((state) => state.checking);
  const checkFailed = useHomeUpdateState((state) => state.checkFailed);
  const graphProblem = useHomeUpdateState((state) => state.graphProblem);
  const [cancelling, setCancelling] = useState(false);
  const open = useUpdateState((state) => state.noticeOpen);
  const now = useMinute();
  const updateKeys = useCommandKeys("updates.show");
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const drawn = usePopoverPresence(open, panelRef, buttonRef);
  const inReach = mac.contact === "in-reach";

  useEffect(() => {
    if (inReach) void readHomeUpdate();
  }, [inReach]);
  const every = !update?.fork
    ? READ_EVERY_MS
    : homeUpdateMoves(update)
      ? READ_MOVING_EVERY_MS
      : READ_FORK_EVERY_MS;
  useEffect(() => {
    if (!inReach) return;
    const interval = setInterval(() => void readHomeUpdate(), every);
    return () => clearInterval(interval);
  }, [inReach, every]);

  useFollowersMoving();

  const view = update
    ? homeUpdateView(update, {
        name: mac.name,
        inReach,
        checks: mac.homeUpdateChecks === true,
        checking,
        checkFailed,
        now,
      })
    : null;
  const { home: homeWaits, here } = homeNoticeParts(update, inReach);
  const shown = homeWaits || here !== null;

  useEffect(() => {
    if (!shown && open) setOpen(false);
  }, [shown, open]);

  useEffect(() => {
    if (open && drawn) {
      const panel = panelRef.current;
      // The graph's counts come before its buttons, which are what a press here is for.
      const first =
        panel?.querySelector<HTMLButtonElement>(
          "[data-fork-part] [data-update-action]:not([data-update-check]):not([disabled])",
        ) ??
        panel?.querySelector<HTMLButtonElement>("[data-fork-part] [data-update-check]") ??
        panel?.querySelector<HTMLButtonElement>("button:not([disabled])");
      if (first) focusWithRing(first);
    }
  }, [open, drawn]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!shown || !update || !view) return null;
  const noDrag = { WebkitAppRegion: "no-drag" } as React.CSSProperties;
  const name = mac.name;
  const toRow = () => {
    setOpen(false);
    useShellStore.setState({ view: "settings", settingsSection: "general" });
    askHomeUpdate();
  };
  // Out of reach, the line says so: a graph of what it was would read as how it stands.
  const graph = inReach ? homeForkStep(update, { name, checkFailed, pressed: cancelling }) : null;
  const pressGraph = (action: ForkPartAction) => {
    if (action === "check") void checkHomeUpdate();
    else if (action === "latest") toRow();
    else if (action === "later") {
      setCancelling(true);
      void cancelHomeRestart().finally(() => setCancelling(false));
    }
  };
  const hereSaid = here ? homeFollowerView(here, update, { name, inReach }) : null;

  return (
    <div ref={rootRef} style={{ position: "relative", ...noDrag }}>
      <IconButton
        ref={buttonRef}
        label={m.shellUpdateAvailable({
          version: update.fork?.main.commit ?? update.offered ?? update.version,
        })}
        tone="accent"
        {...updateKeys}
        onClick={() => setOpen((value) => !value)}
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M12 8v8m-4-4 4 4 4-4" />
        </svg>
      </IconButton>
      {drawn && (
        <div
          ref={panelRef}
          data-home-update-notice=""
          style={{
            position: "absolute",
            top: "calc(100% + 8px)",
            right: 0,
            width: graph ? 380 : 340,
            background: "var(--bg-2)",
            border: "1px solid var(--line-1)",
            borderRadius: "var(--radius-m)",
            boxShadow: "var(--shadow-2)",
            padding: "14px 16px",
            display: "flex",
            flexDirection: "column",
            gap: 10,
            zIndex: 20,
          }}
        >
          {homeWaits && graph && (
            <>
              <MicroLabel>{name}</MicroLabel>
              <ForkStepPart
                step={graph}
                checkedAt={update.checkedAt}
                checking={checking}
                checkOff={checking}
                now={now}
                onAction={pressGraph}
                onShowChanges={showHomeChanges}
              />
              {graphProblem && <SettingError error={graphProblem} />}
            </>
          )}
          {homeWaits && !graph && (
            <>
              <MicroLabel>{`${name}${FACT_GAP}${homeChannelName(update.channel)}`}</MicroLabel>
              <div
                role="status"
                style={{
                  fontSize: "var(--text-sm)",
                  color: view.tone === "danger" ? "var(--danger)" : "var(--fg-1)",
                }}
              >
                {view.line}
              </div>
              {view.percent !== undefined && (
                <progress
                  value={view.percent}
                  max={100}
                  style={{ width: "100%", accentColor: "var(--accent)" }}
                />
              )}
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  justifyContent: "flex-end",
                  gap: "var(--space-2)",
                }}
              >
                {view.check && (
                  <Button
                    variant={view.check.beside ? "ghost" : "secondary"}
                    size="sm"
                    disabled={view.check.disabled}
                    onClick={() => void checkHomeUpdate()}
                  >
                    {view.check.label}
                  </Button>
                )}
                {view.primary && (
                  <WorkingButton
                    variant={view.primary.action === "later" ? "secondary" : "primary"}
                    size="sm"
                    onPress={() =>
                      view.primary?.action === "later"
                        ? window.infinitary.update.home.later().then(heardHomeUpdate)
                        : toRow()
                    }
                  >
                    {view.primary.label}
                  </WorkingButton>
                )}
              </div>
            </>
          )}
          {here && hereSaid && (
            <>
              <MicroLabel>{here.name}</MicroLabel>
              <div
                style={{
                  fontSize: "var(--text-sm)",
                  color:
                    hereSaid.tone === "danger"
                      ? "var(--danger)"
                      : hereSaid.tone === "warn"
                        ? "var(--warn)"
                        : "var(--fg-1)",
                }}
              >
                {hereSaid.line}
              </div>
              {hereSaid.button && hereSaid.button.action !== "devices" && (
                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <Button variant="secondary" size="sm" onClick={() => void installHomeVersion()}>
                    {hereSaid.button.label}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
