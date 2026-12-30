import { formatDateTime, formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import type { QuotaProviderView } from "@shared/quota";
import { useEffect, useId, useRef, useState } from "react";
import { Button, type RowMenuItem } from "../design";
import { PanelExpandChevron } from "../design/panel/PanelExpandChevron";

function preview(row: QuotaProviderView) {
  // The usage parser falls back to a slot's name for unfamiliar durations. A longer
  // allowance in the primary slot is not a five-hour allowance (for example, Go).
  const weekly = row.windows.find(
    (w) => w.id === "weekly" && (!w.windowSeconds || w.windowSeconds === 7 * 86400),
  );
  const session = row.windows.find(
    (w) => w.id === "five_hour" && (!w.windowSeconds || w.windowSeconds === 5 * 3600),
  );
  const name = (type: string) => {
    if (type !== "codex_rate_limits") return m.settingsSubscriptionsResetSaved();
    if (weekly && !session) return m.settingsSubscriptionsResetWeekly();
    if (session && !weekly) return m.settingsSubscriptionsResetSession();
    return m.settingsSubscriptionsResetFull();
  };
  const percent = (value: number) => formatNumber(value / 100, { style: "percent" });
  const full = percent(100);
  const details = row.savedResets?.details;
  const refill = [];
  if (!details || details[0]?.type === "codex_rate_limits") {
    for (const window of row.windows) {
      if (window.id !== "weekly" && window.id !== "five_hour") continue;
      if (window.percentRemaining === undefined || window.percentRemaining >= 100) continue;
      const values = { left: percent(window.percentRemaining), full };
      if (window === weekly) refill.push(m.settingsSubscriptionsResetRefillWeekly(values));
      else if (window === session) refill.push(m.settingsSubscriptionsResetRefillSession(values));
      else refill.push(m.settingsSubscriptionsResetRefillFrom(values));
    }
  }
  return (
    <>
      {details && (
        <ul className="fm-reset-list">
          {details.map(({ type, expiresAtMs }, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: identical grants occupy distinct read-only rows and no reset id leaves the reader.
            <li key={index}>
              <span>{name(type)}</span>
              {expiresAtMs !== null && (
                <span>
                  {m.settingsSubscriptionsResetExpires({
                    date: formatDateTime(expiresAtMs, {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    }),
                  })}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <div>
        {refill.join(" ") || m.settingsSubscriptionsResetRefill({ full })}{" "}
        {m.settingsSubscriptionsResetWarning()}
      </div>
      {row.savedResets?.applicable === 0 && <div>{m.settingsSubscriptionsResetNotYet()}</div>}
    </>
  );
}

export function useSavedResetPanel(
  row: QuotaProviderView | undefined,
  line: string | undefined,
  redeem: (() => Promise<unknown> | void) | undefined,
  off: string | undefined,
) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const id = useId();
  const count = row?.provider === "codex" ? row.savedResets?.available : undefined;
  const held = !!count && !!redeem;
  useEffect(() => {
    if (!held) setOpen(false);
    else if (open) cancel.current?.focus();
  }, [open, held]);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  const show = () => {
    if (open) cancel.current?.focus();
    else setOpen(true);
  };
  const item: RowMenuItem | null =
    !redeem || count === undefined
      ? null
      : {
          id: "use-saved-reset",
          label: m.settingsSubscriptionsMenuUseReset(),
          detail:
            count === 0
              ? m.settingsSubscriptionsResetNone()
              : (off ?? m.settingsSubscriptionsMenuUseResetDetail()),
          disabled: count === 0 || !!off || pending,
          onSelect: show,
        };
  if (!row || !held || !redeem || !line) return { item };
  const confirm = async () => {
    if (pending || off) return;
    setPending(true);
    try {
      await redeem();
    } finally {
      setPending(false);
      setOpen(false);
      // A sign-in can take focus while Codex is working.
      if (document.activeElement === document.body) trigger.current?.focus();
    }
  };
  return {
    item,
    line: (
      <button
        type="button"
        className="fm-subs-credits"
        data-saved-resets=""
        ref={trigger}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-disabled={pending || undefined}
        onClick={pending ? undefined : open ? close : show}
      >
        <span>{line}</span>
        <PanelExpandChevron collapsed={!open} />
      </button>
    ),
    panel: open && (
      <section
        className="fm-subs-panel"
        data-reset-panel=""
        id={id}
        aria-label={line}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || pending) return;
          event.stopPropagation();
          close();
        }}
      >
        {preview(row)}
        {off && <div>{off}</div>}
        <div className="fm-reset-actions">
          <Button
            variant="secondary"
            size="sm"
            disabled={!!off}
            pending={pending}
            onClick={confirm}
          >
            {m.settingsSubscriptionsMenuUseReset()}
          </Button>
          <Button ref={cancel} variant="ghost" size="sm" disabled={pending} onClick={close}>
            {m.settingsSubscriptionsResetSlotsCancel()}
          </Button>
        </div>
      </section>
    ),
  };
}
