import {
  forkFeatures,
  forkFeaturesByArea,
  SUPERSEDED,
  supersededForkFeatures,
} from "@shared/forkFeatures";
import * as m from "@shared/i18n/messages.generated";
import type React from "react";
import { useEffect, useState } from "react";
import { useShellStore } from "../app/store";
import { focusWithRing, StarGlyph, useRestLabel } from "../design";
import { rowStep } from "./panelsWords";
import { ROW_GAP, SECTION_GAP, SectionLabel, SettingRow } from "./settingRows";

/** `code` spans are the only markup FORK.md's sentences keep. */
function sentence(text: string) {
  return text.split("`").map((part, index) =>
    index % 2 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one fixed sentence never move
      <code key={index} style={{ fontFamily: "var(--font-mono)" }}>
        {part}
      </code>
    ) : (
      part
    ),
  );
}

const rowId = (name: string) => `fork-feature-${name}`;

/** Out of the Tab order: its row is the list's stop, and Space or Enter there presses it. */
function Star({
  name,
  starred,
  onToggle,
}: {
  name: string;
  starred: boolean;
  onToggle: () => void;
}) {
  const label = starred ? m.settingsForkUnstar({ name }) : m.settingsForkStar({ name });
  const rest = useRestLabel(label);
  return (
    <button
      {...rest}
      type="button"
      data-fork-star=""
      tabIndex={-1}
      // The label is in the window's language, inside a page marked English.
      lang={typeof document === "undefined" ? undefined : document.documentElement.lang}
      aria-label={label}
      aria-pressed={starred}
      onClick={onToggle}
    >
      <StarGlyph starred={starred} />
    </button>
  );
}

export function ForkTab() {
  const areas = forkFeaturesByArea([...forkFeatures(), ...supersededForkFeatures()]);
  const names = areas.flatMap(([, features]) => features.map((feature) => feature.name));
  const starred = useShellStore((s) => s.starredForkFeatures);
  const toggle = useShellStore((s) => s.toggleForkFeatureStar);
  const saveError = useShellStore((s) =>
    s.appearanceError?.choice === "starredForkFeatures" ? s.appearanceError.message : null,
  );
  const [focused, setFocused] = useState<string | null>(null);
  // The row whose star was last pressed, where a refused save is told.
  const [pressed, setPressed] = useState<string | null>(null);
  const current = focused !== null && names.includes(focused) ? focused : names[0];

  useEffect(() => {
    useShellStore.getState().refreshAppearance();
  }, []);

  const press = (name: string) => {
    setPressed(name);
    toggle(name);
  };

  const onRowKey = (event: React.KeyboardEvent<HTMLDivElement>, name: string) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    // On the star itself Space and Enter already press it.
    if ((event.key === " " || event.key === "Enter") && event.target === event.currentTarget) {
      event.preventDefault();
      if (!event.repeat) press(name);
      return;
    }
    const next = rowStep(event.key, names, name);
    if (next === null) return;
    event.preventDefault();
    const row = document.querySelector<HTMLElement>(`[data-setting="${CSS.escape(rowId(next))}"]`);
    if (row) focusWithRing(row);
  };

  return (
    // FORK.md is written in English whatever language the window speaks.
    <div data-fork-features="" lang="en" dir="ltr">
      {areas.map(([area, features]) => {
        const superseded = area === SUPERSEDED;
        return (
          <div
            key={area}
            data-fork-superseded={superseded ? "" : undefined}
            style={{ marginBottom: SECTION_GAP }}
          >
            <SectionLabel>{area}</SectionLabel>
            <div style={{ display: "flex", flexDirection: "column", gap: ROW_GAP }}>
              {features.map(({ name, summary }) => (
                <SettingRow
                  key={name}
                  // Written out, not rowId(name): the place-coverage test reads the
                  // registered fork-feature- prefix from this template's text.
                  id={`fork-feature-${name}`}
                  title={name}
                  description={sentence(summary)}
                  control={null}
                  quiet={superseded}
                  error={pressed === name ? saveError : null}
                  afterTitle={
                    <Star
                      name={name}
                      starred={starred.includes(name)}
                      onToggle={() => press(name)}
                    />
                  }
                  rowProps={{
                    role: "group",
                    "aria-label": name,
                    // The grey and the label above say it to the eye; arrowing
                    // from row to row skips the label.
                    "aria-description": superseded ? SUPERSEDED : undefined,
                    // i18n-exempt: key names in the ARIA shortcut syntax, not words a person reads
                    "aria-keyshortcuts": "Space Enter",
                    tabIndex: name === current ? 0 : -1,
                    onFocus: () => setFocused(name),
                    onKeyDown: (event) => onRowKey(event, name),
                  }}
                />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
