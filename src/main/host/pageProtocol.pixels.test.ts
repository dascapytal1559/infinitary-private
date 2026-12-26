import type { HostPageEvents } from "@core/host";
import { describe, expect, it } from "vitest";
import { AskGrants, type ProtocolPage, protocolCommands, protocolState } from "./pageProtocol";

/**
 * A page reads and scrolls the same on every screen. Intent, INF-1077: on a
 * Mac with a Retina display a scroll to the bottom stopped half way down and
 * answered with the whole page instead of the lines on screen, since the
 * browser measures a page snapshot and a scroll's target in the screen's
 * pixels, two to each of the page's.
 *
 * The answers are Electron 43.10.1's own, recorded on one Mac for one page at
 * each scale: 1280×800, scrolled 1,240 down, with a heading, a one-pixel field
 * that screen readers cannot see, a button at 120 and one at 2,000. The page
 * reads `devicePixelRatio` 1 at both.
 */

const TEXTS = ["4b1f-token", "visible", "1", "none", "read-only"];
/** Where each laid-out element sits in the document's list, and its number. */
const HEADING = { index: 9, node: 10 };
const FIELD = { index: 11, node: 12 };
const SHOW_MENU = { index: 12, node: 13 };
const END_OF_PAGE = { index: 14, node: 15 };

const RECORDED = {
  "an ordinary screen": {
    window: 1280,
    scrolled: 1240,
    bounds: [
      [0, 0, 1280, 800],
      [20, 40, 202.21875, 46],
      [20, 80, 1, 1],
      [20, 120, 200, 40],
      [20, 2000, 200, 40],
    ],
  },
  "a Retina display": {
    window: 2560,
    scrolled: 2480,
    bounds: [
      [0, 0, 2560, 1600],
      [40, 80, 404.421875, 92],
      [40, 160, 2, 2],
      [40, 240, 400, 80],
      [40, 4000, 400, 80],
    ],
  },
};

function read({ window, scrolled, bounds }: (typeof RECORDED)["a Retina display"]) {
  const answers: Record<string, unknown> = {
    "Page.getLayoutMetrics": {
      visualViewport: { clientWidth: window, clientHeight: window / 1.6, pageX: 0, pageY: 1240 },
      cssVisualViewport: { clientWidth: 1280, clientHeight: 800, pageX: 0, pageY: 1240 },
    },
    "DOMSnapshot.captureSnapshot": {
      strings: TEXTS,
      documents: [
        {
          nodes: {
            parentIndex: [-1, 0, 0, 2, 2, 2, 2, 2, 2, 8, 9, 8, 8, 12, 8, 14],
            nodeName: Array(16).fill(-1),
            backendNodeId: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
            attributes: Array(16).fill([]),
            inputValue: { index: [FIELD.index], value: [0] },
          },
          layout: {
            nodeIndex: [0, HEADING.index, FIELD.index, SHOW_MENU.index, END_OF_PAGE.index],
            bounds,
            styles: [[], ...Array(4).fill([1, 2, 3, 4])],
          },
          scrollOffsetX: 0,
          scrollOffsetY: scrolled,
        },
      ],
    },
    "Accessibility.getFullAXTree": {
      nodes: [
        ["1", "RootWebArea", "Long page", 1, ["10", "13", "15"]],
        ["10", "heading", "Long page", HEADING.node, []],
        ["13", "button", "Show menu", SHOW_MENU.node, []],
        ["15", "button", "End of page", END_OF_PAGE.node, []],
      ].map(([nodeId, role, name, backendDOMNodeId, childIds]) => ({
        nodeId,
        ignored: false,
        role: { value: role },
        name: { value: name },
        backendDOMNodeId,
        childIds,
      })),
    },
  };
  return on(async (method) => answers[method]).nodes();
}

/** The page's commands over a stand-in that gives these answers. */
function on(answer: (method: string, params?: Record<string, unknown>) => Promise<unknown>) {
  const page: ProtocolPage = {
    sendTo: async <T>(method: string, params?: Record<string, unknown>) =>
      ((await answer(method, params)) ?? {}) as T,
    events: new Proxy({} as HostPageEvents, { get: () => () => undefined }),
    onRefused: () => undefined,
    allow: () => false,
    grants: new AskGrants(),
    alive: () => true,
    url: () => "https://shop.example/",
    clipboard: { readText: () => "", keep: () => undefined, clear: () => {}, empty: () => true },
  };
  return protocolCommands(page, protocolState(page, { width: 1280, height: 800 }));
}

describe.each(Object.entries(RECORDED))("a scrolled page read on %s", (_screen, recorded) => {
  it("places what the window shows in the page's own pixels, and nothing it scrolled past", async () => {
    const placed = (await read(recorded)).map(({ name, role, onScreen, box }) => ({
      thing: `${role} ${name}`,
      onScreen,
      box,
    }));
    expect(placed.slice(1)).toEqual([
      { thing: "heading Long page", onScreen: false, box: undefined },
      { thing: "button Show menu", onScreen: false, box: undefined },
      {
        thing: "button End of page",
        onScreen: true,
        box: { x: 20, y: 760, width: 200, height: 40 },
      },
    ]);
  });

  it("holds a field one pixel wide as not drawn, so a picture is not refused for it", async () => {
    expect((await read(recorded)).flatMap((node) => node.drawnTyped ?? [])).toEqual([]);
  });
});

/**
 * Recorded the same way for a page 3,000 tall, whose bottom is 2,200 down. On
 * the Retina display a target at 2,999 scrolled it only 1,100 down, and one at
 * 5,999 all the way.
 */
it.each([
  { screen: "an ordinary screen", contentSize: { width: 1280, height: 3000 }, last: 2999 },
  { screen: "a Retina display", contentSize: { width: 2560, height: 6000 }, last: 5999 },
])("scrolls to the page's last pixel on $screen", async ({ contentSize, last }) => {
  const targets: unknown[] = [];
  await on(async (method, params) => {
    if (method === "DOM.getDocument")
      return { root: { children: [{ nodeName: "HTML", backendNodeId: 2 }] } };
    if (method === "Page.getLayoutMetrics")
      return { contentSize, cssContentSize: { width: 1280, height: 3000 } };
    if (method === "DOM.scrollIntoViewIfNeeded") targets.push(params?.rect);
    return undefined;
  }).scroll("bottom");
  expect(targets).toEqual([{ x: 0, y: last, width: 1, height: 1 }]);
});
