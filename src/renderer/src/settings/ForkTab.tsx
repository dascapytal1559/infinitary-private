import { FACT_GAP } from "@shared/factGap";
import {
  FORK_STARS,
  type ForkFeature,
  forkFeaturesByArea,
  listedForkFeatures,
  SUPERSEDED,
  starredIn,
} from "@shared/forkFeatures";
import { type ForkPictures, forkPictures } from "@shared/forkPictures";
import * as m from "@shared/i18n/messages.generated";
import { useCallback, useEffect, useState } from "react";
import { IconButton, StarGlyph } from "../design";
import { newestAnswers } from "../devices/useFollowAdded";
import { AskAboutThis, EntryHead, type ListEntry, ListPage, useOpenEntry } from "./ListPage";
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

type Stars = {
  starred: string[];
  toggle: (name: string) => void;
  /** Why the last star pressed here was refused, until the next press. */
  error: string | null;
};

/**
 * The stars the first mate's computer keeps, read again whenever any window
 * or phone sets one there.
 */
function useForkStars(): Stars {
  const [starred, setStarred] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  // A star's answer waits until it is saved, so a read sent after it can answer first.
  const [answerTo] = useState(() => newestAnswers<string[]>(setStarred));
  const read = useCallback(() => {
    const take = answerTo();
    void window.infinitary.settings
      .forkFeatures()
      .then((areas) => take(starredIn(areas)))
      .catch(() => {});
  }, [answerTo]);
  useEffect(() => {
    read();
    return window.infinitary.plugins.db.onChange(({ extensionId }) => {
      if (extensionId === FORK_STARS.extensionId) read();
    });
  }, [read]);
  const toggle = (name: string) => {
    const on = !starred.includes(name);
    setError(null);
    setStarred((now) => (on ? [...now, name] : now.filter((one) => one !== name)));
    const take = answerTo();
    window.infinitary.settings
      .setForkStar(name, on)
      .then((areas) => take(starredIn(areas)))
      .catch((caught: unknown) => {
        setError(caught instanceof Error ? caught.message : String(caught));
        read();
      });
  };
  return { starred, toggle, error };
}

/** Settings → Features: what the fork adds, and what of it upstream has since built its own way. */
export function ForkTab() {
  const [features] = useState(() => listedForkFeatures());
  const stars = useForkStars();
  const { starred } = stars;
  const [find, setFind] = useState("");
  const [openId, setOpen] = useOpenEntry("fork");

  const open = features.find((feature) => feature.id === openId);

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
        .join(FACT_GAP),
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
      entry={open ? <OpenFeature key={open.id} feature={open} stars={stars} /> : null}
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

const PICTURES = forkPictures();

/** A feature's pictures, small, the before beside the after where both exist. */
export function FeaturePictures({
  id,
  name,
  pictures = PICTURES,
}: {
  id: string;
  name: string;
  pictures?: Map<string, ForkPictures>;
}) {
  const { before, after } = pictures.get(id) ?? {};
  if (!before && !after) return null;
  const shown = [
    before && { src: before, label: m.cardHeadingBefore() },
    after && { src: after, label: before ? m.cardHeadingAfter() : undefined },
  ].filter((one): one is { src: string; label: string | undefined } => Boolean(one));
  return (
    <div
      data-fork-pictures=""
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: "var(--space-3)",
        margin: "var(--space-3) 0",
      }}
    >
      {shown.map(({ src, label }) => (
        <figure key={src} style={{ margin: 0, flex: "1 1 12rem", maxWidth: "22rem" }}>
          <img
            src={src}
            alt={label ? `${name}${FACT_GAP}${label}` : name}
            loading="lazy"
            style={{
              display: "block",
              width: "100%",
              height: "auto",
              borderRadius: "var(--radius-m)",
              border: "1px solid var(--line-1)",
            }}
          />
          {label && (
            <figcaption
              style={{
                color: "var(--fg-2)",
                fontSize: "var(--text-xs)",
                marginTop: "var(--space-1)",
              }}
            >
              {label}
            </figcaption>
          )}
        </figure>
      ))}
    </div>
  );
}

function OpenFeature({ feature, stars }: { feature: ForkFeature; stars: Stars }) {
  const { id, name, summary, why, area } = feature;
  const starred = stars.starred.includes(name);
  const { toggle, error: saveError } = stars;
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
      <FeaturePictures id={id} name={name} />
      <h3>{area === SUPERSEDED ? m.settingsForkUpstreamBuilt() : m.cardHeadingWhy()}</h3>
      <p data-entry-words="" lang={WRITTEN_IN} dir="auto">
        {sentence(why)}
      </p>
    </>
  );
}
