import "../../src/renderer/src/design/styles.css";
import "../../src/panels/knowledge/browser.css";
import "../../src/renderer/src/design/core/chipSegment.css";
import "../../src/renderer/src/accounts/customApi.css";
import "../../src/renderer/src/settings/budgetSheet.css";
import "../../src/renderer/src/settings/devices.css";
import "../../src/renderer/src/settings/models.css";
import "../../src/renderer/src/settings/usage.css";
import "../../src/renderer/src/settings/usageConnection.css";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { ShareDaysSelect } from "../../src/renderer/src/cards/share/ShareDaysSelect";
import {
  frameStylesheet,
  panelStylesheet,
} from "../../src/renderer/src/plugins/frames/frameStylesheet";
import { SELECT_STYLE } from "../../src/renderer/src/settings/automationParts";
import { FIRSTMATE_SELECT_STYLE } from "../../src/renderer/src/settings/GeneralTab";

/**
 * INF-58, the captain's ask: every select draws its own chevron, as INF-50's
 * card shows it. INF-647, Kun's change the captain chose on row 57 of
 * INF-589: the chevron sits 12px from the end edge and the words keep the
 * select's own padding, with nothing set beside it. The captain's later ask,
 * "down caret too big": the chevron is 8px wide and 4px tall.
 */

/** --space-3 between the end edge and the chevron's point. */
const CHEVRON_INSET = 12;
/** Half the chevron's width, and its height. */
const CHEVRON_ARM = 4;
/** The inset, both arms, then --space-2 before the words. */
const END_ROOM = CHEVRON_INSET + 2 * CHEVRON_ARM + 8;

const SELECTS: {
  name: string;
  wrap?: string;
  own?: string;
  style?: React.CSSProperties;
  pad: number;
}[] = [
  { name: "Settings rows", style: FIRSTMATE_SELECT_STYLE, pad: 12 },
  { name: "automation", style: SELECT_STYLE, pad: 10 },
  { name: "custom API", wrap: "fm-custom-api", pad: 14 },
  { name: "budget", wrap: "fm-budget-field", pad: 14 },
  { name: "usage connection", wrap: "fm-usage-conn-form", pad: 14 },
  { name: "usage filters", wrap: "fm-usage-filters", pad: 8 },
  { name: "usage sort", wrap: "fm-usage-task-sort", pad: 8 },
  { name: "model reasoning", wrap: "fm-models-reasoning", pad: 8 },
  { name: "chip segment", wrap: "fm-chip-segment", pad: 8 },
  { name: "model speed", wrap: "fm-models-speed", pad: 8 },
  { name: "device address", own: "fm-devices-address", pad: 8 },
  { name: "Runs on", own: "fm-runs-on", pad: 8 },
  { name: "knowledge", own: "fm-kb-select", pad: 8 },
  { name: "share days", pad: 8 },
];

function drawn(select: Element) {
  const style = (select.ownerDocument.defaultView as Window).getComputedStyle(select);
  return {
    appearance: style.appearance,
    arms: style.backgroundImage.split("linear-gradient(").length - 1,
    start: Number.parseFloat(style.paddingInlineStart),
    end: Number.parseFloat(style.paddingInlineEnd),
    position: style.backgroundPosition,
  };
}

/** Where the two arms sit when the chevron ends `inset` px inside an edge. */
const chevronAt = (side: "left" | "right", inset: number) => {
  const arms = side === "right" ? [inset + CHEVRON_ARM, inset] : [inset, inset + CHEVRON_ARM];
  const from = (px: number) => (side === "right" ? `calc(100% - ${px}px) 50%` : `${px}px 50%`);
  return arms.map(from).join(", ");
};

test("every select in the window draws its chevron 12px in from its end edge, on either side, and keeps its own padding", async () => {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  root.render(
    <>
      {SELECTS.map(({ name, wrap, own, style }) =>
        name === "share days" ? (
          <div key={name} data-name={name}>
            <ShareDaysSelect
              allowance={{ inUse: 1, links: 20, days: 30 }}
              days={7}
              onChange={() => {}}
            />
          </div>
        ) : (
          <div key={name} className={wrap} data-name={name}>
            <select className={own} style={style}>
              <option>Full access</option>
            </select>
          </div>
        ),
      )}
    </>,
  );
  await expect.poll(() => host.querySelectorAll("select").length).toBe(SELECTS.length);
  for (const select of host.querySelectorAll("select")) {
    const name = select.parentElement?.getAttribute("data-name");
    const { appearance, arms, start, end, position } = drawn(select);
    expect({ name, appearance, arms }).toEqual({ name, appearance: "none", arms: 2 });
    expect({ name, end }).toEqual({ name, end: END_ROOM });
    const pad = SELECTS.find((each) => each.name === name)?.pad ?? 0;
    expect({ name, start }).toEqual({ name, start: pad });
    expect({ name, position }).toEqual({ name, position: chevronAt("right", CHEVRON_INSET) });
    // Only the arrow changes: the height stays the native select's, 1px more
    // above and below than the box its padding and words make.
    const height = select.getBoundingClientRect().height;
    select.style.minBlockSize = "0";
    expect({ name, kept: height - select.getBoundingClientRect().height }).toEqual({
      name,
      kept: 2,
    });
    select.style.minBlockSize = "";
    select.dir = "rtl";
    expect({ name, position: drawn(select).position }).toEqual({
      name,
      position: chevronAt("left", CHEVRON_INSET),
    });
    select.dir = "ltr";
    const bright = getComputedStyle(select).backgroundImage;
    select.disabled = true;
    expect(getComputedStyle(select).backgroundImage, `${name} dims when disabled`).not.toBe(bright);
  }
  root.unmount();
  host.remove();
});

test("a card's select and a panel's draw the same chevron, and a list box keeps none", async () => {
  for (const sheet of [frameStylesheet(), panelStylesheet()]) {
    const frame = document.body.appendChild(document.createElement("iframe"));
    frame.srcdoc = `<style>${sheet}</style><select id="one" style="padding: 8px 12px"><option>Friday</option></select><select id="list" multiple><option>Friday</option></select>`;
    await new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
    const inside = (id: string) => frame.contentDocument?.getElementById(id) as Element;
    expect(drawn(inside("one"))).toEqual({
      appearance: "none",
      arms: 2,
      start: 12,
      end: END_ROOM,
      position: chevronAt("right", CHEVRON_INSET),
    });
    expect(drawn(inside("list")).arms).toBe(0);
    frame.remove();
  }
});
