import {
  type ForkFeature,
  forkFeaturesByArea,
  listedForkFeatures,
  SUPERSEDED,
} from "@shared/forkFeatures";
import * as m from "@shared/i18n/messages.generated";
import { useEffect, useState } from "react";
import { useShellStore } from "../app/store";
import { IconButton, StarGlyph } from "../design";
import { AskAboutThis, EntryHead, type ListEntry, ListPage, useOpenEntry } from "./ListPage";
import { useReportOpenItem } from "./reportOnScreen";
import { SettingError } from "./settingRows";

// FORK.md is written in English whatever language the window speaks.
const WRITTEN_IN = "en";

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

/** Settings → Features: what the fork adds, and what of it upstream has since built its own way. */
export function ForkTab() {
  const [features] = useState(() => listedForkFeatures());
  const starred = useShellStore((s) => s.starredForkFeatures);
  const [find, setFind] = useState("");
  const [openId, setOpen] = useOpenEntry("fork");

  useEffect(() => {
    useShellStore.getState().refreshAppearance();
  }, []);

  const open = features.find((feature) => feature.id === openId);
  useReportOpenItem("fork", open ? { id: open.id, title: open.name } : null);

  const entryOf = (feature: ForkFeature): ListEntry => {
    const star = starred.includes(feature.name);
    const superseded = feature.area === SUPERSEDED;
    return {
      id: feature.id,
      name: feature.name,
      quiet: superseded,
      end: star ? <StarGlyph starred /> : undefined,
      // The grey and the head above say it to the eye; arrowing from row to row skips the head.
      description: [star && m.settingsForkStarred(), superseded && SUPERSEDED]
        .filter(Boolean)
        .join(" · "),
    };
  };
  const words = find.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const found = features.filter(({ name, summary, why }) => {
    const text = [name, summary, why].join("\n").toLocaleLowerCase();
    return words.every((word) => text.includes(word));
  });

  return (
    <ListPage
      id="fork"
      title={m.panelSettingsFork()}
      lang={WRITTEN_IN}
      groups={forkFeaturesByArea(found).map(([area, inArea]) => ({
        id: area,
        name: area,
        entries: inArea.map(entryOf),
      }))}
      empty={m.settingsForkNoMatch()}
      find={{
        label: m.settingsForkFind({ count: features.length }),
        value: find,
        onChange: setFind,
      }}
      open={openId}
      onOpen={setOpen}
      entry={open ? <OpenFeature key={open.id} feature={open} /> : null}
      overview={{
        title: m.settingsForkCount({ count: features.length }),
        lines: <p>{m.settingsForkAbout()}</p>,
        sections: [
          {
            title: m.settingsForkStarred(),
            entries: features.filter(({ name }) => starred.includes(name)).map(entryOf),
          },
        ],
      }}
    />
  );
}

function OpenFeature({ feature }: { feature: ForkFeature }) {
  const { name, summary, why, area } = feature;
  const starred = useShellStore((s) => s.starredForkFeatures.includes(name));
  const toggle = useShellStore((s) => s.toggleForkFeatureStar);
  const saveError = useShellStore((s) =>
    s.appearanceError?.choice === "starredForkFeatures" ? s.appearanceError.message : null,
  );
  // A star refused on another feature is not this one's news.
  const [pressed, setPressed] = useState(false);
  return (
    <>
      <EntryHead
        name={name}
        lang={WRITTEN_IN}
        state={
          <span lang={WRITTEN_IN} dir="auto">
            {area}
          </span>
        }
        actions={
          <>
            <AskAboutThis name={name} />
            <IconButton
              label={starred ? m.settingsForkUnstar({ name }) : m.settingsForkStar({ name })}
              size={30}
              tone={starred ? "accent" : "neutral"}
              aria-pressed={starred}
              data-fork-star=""
              onClick={() => {
                setPressed(true);
                toggle(name);
              }}
              style={{ borderRadius: 8 }}
            >
              <StarGlyph starred={starred} />
            </IconButton>
          </>
        }
      />
      {pressed && saveError && <SettingError error={saveError} />}
      <p data-entry-words="" lang={WRITTEN_IN} dir="auto">
        {sentence(summary)}
      </p>
      <h3>{area === SUPERSEDED ? m.settingsForkUpstreamBuilt() : m.cardHeadingWhy()}</h3>
      <p data-entry-words="" lang={WRITTEN_IN} dir="auto">
        {sentence(why)}
      </p>
    </>
  );
}
