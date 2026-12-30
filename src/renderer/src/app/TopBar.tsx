import type { WindowControl, WindowState } from "@shared/channels/shell";
import * as m from "@shared/i18n/messages.generated";
import { TOP_BAR_HEIGHT } from "@shared/macWindowButtons";
import type React from "react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AmbientSoundControl } from "../ambient/AmbientSoundControl";
import { CoveredCapture } from "../cards/CardCapture";
import { IconButton } from "../design";
import { thisDesktop, topLinePadding, WINDOW_CONTROLS } from "../design/core/desktop";
import { FirstMateLine } from "../devices/FirstMateSwitcher";
import { besideChip, CoveredCall } from "./CoveredCall";
import { useCommandKeys } from "./keyHints";
import { ProgramUpdatesNotice } from "./ProgramUpdatesNotice";
import { type BarRoom, ProjectFocusControl } from "./ProjectFocusControl";
import { ReducedMotionIndicator } from "./ReducedMotionIndicator";
import { useShellStore } from "./store";
import { UpdateIndicator } from "./UpdateIndicator";
import { WorkSetupLine } from "./WorkSetupNotice";
import { WrappedDoor } from "./WrappedDoor";

const icoS = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

const Ico = {
  gear: (
    <svg width="16" height="16" viewBox="0 0 24 24" {...icoS} aria-hidden="true">
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  ),
  // The window's own buttons where the app draws them: Lucide minus,
  // square, copy and x.
  minimize: (
    <svg width="16" height="16" viewBox="0 0 24 24" {...icoS} aria-hidden="true">
      <path d="M5 12h14" />
    </svg>
  ),
  maximize: (
    <svg width="16" height="16" viewBox="0 0 24 24" {...icoS} aria-hidden="true">
      <rect width="18" height="18" x="3" y="3" rx="2" />
    </svg>
  ),
  restore: (
    <svg width="16" height="16" viewBox="0 0 24 24" {...icoS} aria-hidden="true">
      <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
    </svg>
  ),
  close: (
    <svg width="16" height="16" viewBox="0 0 24 24" {...icoS} aria-hidden="true">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  ),
};

/** The Settings mark, for the phone layout's bar too. */
export const GEAR_ICON = Ico.gear;

export type TopBarProps = {
  /** Puts Settings up at the front of the stage (docs/renderer.md, "Settings on the stage"). */
  onSettings: () => void;
};

/** The room kept between the bar's left part and the centred project pill, px: `--space-3`. */
const PILL_CLEARANCE = 12;

/**
 * How wide the bar's left part may grow, px, so its words stop short of the
 * centred project pill rather than running under it: the pill floats over
 * the bar, out of its flow, so nothing else keeps them apart. Null while no
 * pill shows; while the pill's row is open the left part keeps the room it
 * had, since the row places itself from that part's edge.
 */
function useRoomBeforePill(
  bar: React.RefObject<HTMLDivElement | null>,
  start: React.RefObject<HTMLDivElement | null>,
): number | null {
  const [room, setRoom] = useState<number | null>(null);
  useLayoutEffect(() => {
    const barNode = bar.current;
    const startNode = start.current;
    if (!barNode || !startNode || typeof ResizeObserver !== "function") return;
    let pill: Element | null = null;
    const measure = () => {
      const closed = barNode.querySelector('[data-project-focus="closed"]');
      if (closed !== pill) {
        if (pill) sizes.unobserve(pill);
        pill = closed;
        if (pill) sizes.observe(pill);
      }
      if (!pill) {
        if (!barNode.querySelector("[data-project-focus]")) setRoom(null);
        return;
      }
      const pillBox = pill.getBoundingClientRect();
      const startBox = startNode.getBoundingClientRect();
      const fromStart =
        getComputedStyle(barNode).direction === "rtl"
          ? startBox.right - pillBox.right
          : pillBox.left - startBox.left;
      setRoom(Math.max(0, Math.floor(fromStart - PILL_CLEARANCE)));
    };
    const sizes = new ResizeObserver(measure);
    sizes.observe(barNode);
    // A side showing nothing moves the pill with --stage-shift while nothing
    // else resizes; the box that ends at the stage's middle does.
    const middle = barNode.querySelector("[data-topbar-middle]");
    if (middle) sizes.observe(middle);
    // The pill comes and goes with the projects, and opens into its row.
    const changes = new MutationObserver(measure);
    changes.observe(barNode, {
      childList: true,
      subtree: true,
      attributeFilter: ["data-project-focus"],
    });
    measure();
    return () => {
      sizes.disconnect();
      changes.disconnect();
    };
  }, [bar, start]);
  return room;
}

/**
 * The window's own buttons where the app draws them (design skill readme,
 * "Linux desktop conventions"): Minimize, Maximize or Restore and Close
 * window at the top bar's right, over everything the window shows, as a
 * Mac's own buttons are at its left.
 */
function WindowControls() {
  const [state, setState] = useState<WindowState>({ maximized: false });
  useEffect(() => {
    let live = true;
    void window.infinitary.app
      .windowState()
      .then((read) => {
        if (live) setState(read);
      })
      .catch(() => {});
    const stop = window.infinitary.app.onWindowState(setState);
    return () => {
      live = false;
      stop();
    };
  }, []);
  const control = (which: WindowControl) => {
    void window.infinitary.app
      .controlWindow(which)
      .then(setState)
      .catch(() => {});
  };
  return (
    <div
      data-window-controls=""
      style={
        {
          position: "fixed",
          top: 0,
          right: WINDOW_CONTROLS.inset,
          width: WINDOW_CONTROLS.width,
          height: TOP_BAR_HEIGHT,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          // Over the picture viewer and command search, as a Mac's buttons are.
          zIndex: 50,
          WebkitAppRegion: "no-drag",
        } as React.CSSProperties
      }
    >
      <IconButton label={m.shellTopBarMinimize()} onClick={() => control("minimize")}>
        {Ico.minimize}
      </IconButton>
      <IconButton
        label={state.maximized ? m.shellTopBarRestore() : m.shellTopBarMaximize()}
        onClick={() => control("maximize")}
      >
        {state.maximized ? Ico.restore : Ico.maximize}
      </IconButton>
      <IconButton
        label={m.shellTopBarCloseWindow()}
        // Ctrl+W closes the window where the app draws its own buttons (main/keyboard.ts).
        keys="Ctrl+W"
        aria-keyshortcuts="Control+W"
        onClick={() => control("close")}
      >
        {Ico.close}
      </IconButton>
    </div>
  );
}

export function TopBar({ onSettings }: TopBarProps) {
  const noDrag = { WebkitAppRegion: "no-drag" } as React.CSSProperties;
  const settingsKeys = useCommandKeys("settings.open");
  const undisturbed = useShellStore((s) => s.doNotDisturb !== null);
  // A Mac's own buttons sit inset at the left; where the app draws them,
  // they take the right (design skill readme, "Linux desktop conventions").
  const appControls = thisDesktop().windowControls === "app";
  const barRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const startRoom = useRoomBeforePill(barRef, startRef);
  // The room the project row may open into: between what the bar holds at
  // its left and its buttons at its right, in the bar's own coordinates.
  const room = useCallback((): BarRoom | null => {
    const bar = barRef.current?.getBoundingClientRect();
    const start = startRef.current?.getBoundingClientRect();
    const end = endRef.current?.getBoundingClientRect();
    if (!bar || !start || !end) return null;
    return { left: start.right - bar.left, right: end.left - bar.left };
  }, []);
  return (
    <>
      <div
        ref={barRef}
        data-topbar=""
        style={
          {
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: TOP_BAR_HEIGHT,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            // Leave room for a Mac's window buttons, which sit on the bar's line,
            // or for the window's own buttons where the app draws them.
            padding: topLinePadding("16px"),
            // Unseen with do not disturb on, it would still take the card's clicks as a drag.
            WebkitAppRegion: undisturbed ? "no-drag" : "drag",
          } as React.CSSProperties
        }
      >
        <div
          ref={startRef}
          data-topbar-start=""
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            minWidth: 0,
            maxWidth: startRoom ?? undefined,
          }}
        >
          {/* Which first mate the window shows, and the switcher while several are kept (docs/view.md). */}
          <FirstMateLine />
          {/* The work notice put away with Not now, which reopens it (WorkSetupNotice). */}
          <WorkSetupLine style={noDrag} />
        </div>
        {/* The project pill, over the stage's middle: focus the window on one project (docs/project-focus.md). */}
        <ProjectFocusControl room={room} />
        {/* The bar up to the stage's middle, where the pill stands, for useRoomBeforePill. */}
        <span
          data-topbar-middle=""
          aria-hidden="true"
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: "calc(50% + var(--stage-shift))",
            height: 0,
            pointerEvents: "none",
          }}
        />
        <div
          ref={endRef}
          style={{ display: "flex", alignItems: "center", gap: 6 }}
          data-topbar-actions
        >
          {/* In December, Wrapped's door, first in the group (docs/usage.md, "The December door"). */}
          <WrappedDoor style={noDrag} />
          <UpdateIndicator />
          {/* Beside Infinitary's own: the programs the crew runs (docs/devices.md, "Updating the programs the crew runs"). */}
          <ProgramUpdatesNotice />
          <ReducedMotionIndicator />
          {/* The call, while a maximized card covers its row in the message box (docs/live-voice.md, "The look"). */}
          <CoveredCall style={noDrag} />
          <CoveredCapture style={noDrag} leavesFocusTo={besideChip} />
          <AmbientSoundControl />
          <IconButton
            label={m.shellTopBarSettings()}
            onClick={onSettings}
            style={noDrag}
            {...settingsKeys}
          >
            {Ico.gear}
          </IconButton>
        </div>
        {appControls && <WindowControls />}
      </div>
      {undisturbed && (
        // The window still moves by its top margin (design/styles.css, "Do not disturb").
        <div
          data-undisturbed-drag=""
          aria-hidden="true"
          style={
            {
              position: "absolute",
              top: 0,
              insetInline: 0,
              height: "var(--undisturbed-top)",
              WebkitAppRegion: "drag",
            } as React.CSSProperties
          }
        />
      )}
    </>
  );
}
