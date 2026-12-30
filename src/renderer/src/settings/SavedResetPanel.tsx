import * as m from "@shared/i18n/messages.generated";
import type { QuotaProviderView } from "@shared/quota";
import { useEffect, useId, useRef, useState } from "react";
import { Button, type RowMenuItem } from "../design";
import { PanelExpandChevron } from "../design/panel/PanelExpandChevron";
import type { RowView } from "./accountRows";
import { savedResetPreview } from "./subscriptionsWords";

function preview(row: QuotaProviderView) {
  const { items, warning, note } = savedResetPreview(row);
  return (
    <>
      {items.length > 0 && (
        <ul className="fm-reset-list">
          {items.map(({ name, expiry }, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: identical grants occupy distinct read-only rows and no reset id leaves the reader.
            <li key={index}>
              <span>{name}</span>
              {expiry && <span>{expiry}</span>}
            </li>
          ))}
        </ul>
      )}
      <div>{warning}</div>
      {note && <div>{note}</div>}
    </>
  );
}

export function useSavedResetPanel(
  row: QuotaProviderView | undefined,
  { savedResets: line, noSavedResets }: RowView,
  redeem: (() => Promise<unknown> | void) | undefined,
  off: string | undefined,
  signingIn: boolean,
) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const id = useId();
  const held = !!line && !!redeem;
  const busy = pending || signingIn;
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
    !redeem || (!line && !noSavedResets)
      ? null
      : {
          id: "use-saved-reset",
          label: m.settingsSubscriptionsMenuUseReset(),
          detail: noSavedResets
            ? m.settingsSubscriptionsResetNone()
            : (off ?? m.settingsSubscriptionsMenuUseResetDetail()),
          disabled: noSavedResets || !!off || pending,
          onSelect: show,
        };
  if (!row || !redeem || !line) return { item };
  const confirm = async () => {
    if (busy || off) return;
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
          <Button variant="secondary" size="sm" disabled={!!off} pending={busy} onClick={confirm}>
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
