import { forkFeatures, forkFeaturesByArea } from "./forkFeatures";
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

export function ForkTab() {
  return (
    // FORK.md is written in English whatever language the window speaks.
    <div data-fork-features="" lang="en" dir="ltr">
      {forkFeaturesByArea(forkFeatures()).map(([area, features]) => (
        <div key={area} style={{ marginBottom: SECTION_GAP }}>
          <SectionLabel>{area}</SectionLabel>
          <div style={{ display: "flex", flexDirection: "column", gap: ROW_GAP }}>
            {features.map((feature) => (
              <SettingRow
                key={feature.name}
                id={`fork-feature-${feature.name}`}
                title={feature.name}
                description={sentence(feature.summary)}
                control={null}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
