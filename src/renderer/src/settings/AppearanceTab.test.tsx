import { inLanguage, setCurrentLanguage } from "@shared/i18n/current";
import * as m from "@shared/i18n/messages.generated";
import type { ChangeEvent, ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { useShellStore } from "../app/store";
import { resetShell } from "../app/storeTestKit";
import { CrewLabelTicks, LanguageRow } from "./AppearanceTab";
import { SettingTick } from "./settingRows";

/**
 * The captain's third answer on the language plan's review: on a view of
 * another computer the Language row says it sets only this window's words,
 * since the crew follows the first mate's computer; on that computer it says
 * it sets the crew's words too.
 */

afterEach(() => {
  setCurrentLanguage("en");
  vi.unstubAllGlobals();
  resetShell();
});

function rowMarkup(view: boolean, language: string): string {
  setCurrentLanguage(language);
  return renderToStaticMarkup(<LanguageRow computer="en" view={view} />);
}

it("says on a view that the language sets only this window's words, in English and a chosen language", () => {
  for (const language of ["en", "ja"]) {
    const view = rowMarkup(true, language);
    expect(view).toContain(inLanguage(language, () => m.settingsLanguageDescriptionView()));
    expect(view).not.toContain(inLanguage(language, () => m.settingsLanguageDescription()));
    const home = rowMarkup(false, language);
    expect(home).toContain(inLanguage(language, () => m.settingsLanguageDescription()));
    expect(home).not.toContain(inLanguage(language, () => m.settingsLanguageDescriptionView()));
  }
});

// The captain's ask: tick boxes for the worker title and the model title.
it("turns the work title and the model name off and on, each by its own box", async () => {
  const saved: unknown[] = [];
  vi.stubGlobal("window", {
    infinitary: {
      settings: {
        setAppearance: async (appearance: unknown) => {
          saved.push(appearance);
          return appearance;
        },
      },
    },
  });
  // The window's own page: no card overlay mark on it, and somewhere for the wash to go.
  vi.stubGlobal("document", {
    documentElement: { style: { setProperty: () => {} }, hasAttribute: () => false },
  });
  let ticks: ReactElement<{ children: ReactElement<Parameters<typeof SettingTick>[0]>[] }>;
  // Rendered by hand so the boxes' own handlers can be pressed: there is no DOM here.
  function Probe() {
    ticks = CrewLabelTicks() as typeof ticks;
    return ticks;
  }
  renderToStaticMarkup(<Probe />);
  /** Ticks or unticks the box of those words, and answers what was then saved. */
  const press = async (words: string, checked: boolean) => {
    const tick = ticks.props.children.find((child) => child.props.label === words);
    if (!tick) throw new Error(`No box is named ${words}`);
    const label = SettingTick(tick.props) as ReactElement<{ children: ReactNode[] }>;
    const box = label.props.children[0] as ReactElement<{
      onChange: (event: Pick<ChangeEvent<HTMLInputElement>, "target">) => void;
    }>;
    const before = saved.length;
    box.props.onChange({ target: { checked } as HTMLInputElement });
    await vi.waitFor(() => expect(saved.length).toBeGreaterThan(before));
    return saved.at(-1);
  };
  const look = (showCrewWorkTitles: boolean, showCrewModelNames: boolean) => ({
    showCrewWorkTitles,
    showCrewModelNames,
  });

  expect(await press("Work title", false)).toMatchObject(look(false, true));
  expect(await press("Model name", false)).toMatchObject(look(false, false));
  expect(await press("Work title", true)).toMatchObject(look(true, false));
  expect(await press("Model name", true)).toMatchObject(look(true, true));
  expect(useShellStore.getState()).toMatchObject(look(true, true));
});
