import { contrast, themeRule, workOutTheme } from "@shared/colorThemes";
import { expect, onTestFinished, test } from "vitest";
import "../../src/renderer/src/design/styles.css";
import "../../src/renderer/src/phone/phone.css";
import "../../src/renderer/src/phone/settings/settings.css";

/**
 * docs/themes.md, "A theme's look": status dots stay round whatever corners a
 * look asks, and a field a person sees by its outline alone keeps one when the
 * look takes the lines away. This holds for the phone layout a phone's browser
 * draws, whose sheets came beside the look without seeing it.
 *
 * In Light, every small word the Settings pages draw, their notes, captions,
 * labels and account facts among them, reads at least 4.5:1 on the surface
 * under it (settings.css, `--settings-quiet-fg`).
 *
 * Data: an own theme asking square corners and no lines, the look a person
 * gets from "square corners, no lines"; Light, with a Settings page's words.
 * Layer: the phone layout's own two sheets over the window's, on elements in
 * the shape its components draw.
 * Platform prerequisites: none.
 * Shared resources: none beyond the page this file draws in.
 */

const SEED = {
  background: "#1b1f2a",
  text: "#e6e8ee",
  accent: "#7fb4ff",
  hot: "#f2b35b",
  danger: "#ff6b6b",
  captain: "#c49bff",
};

function wear(look: Parameters<typeof workOutTheme>[1]): void {
  const worked = workOutTheme(SEED, look);
  const sheet = document.createElement("style");
  sheet.textContent = themeRule(worked.tokens, worked.look);
  document.head.append(sheet);
  onTestFinished(() => sheet.remove());
}

function draw(html: string): HTMLElement {
  const host = document.createElement("div");
  host.innerHTML = html;
  document.body.append(host);
  onTestFinished(() => host.remove());
  return host;
}

const DOTS = [
  [".phone-unread", `<span class="phone-unread"></span>`],
  [".phone-risk-rows i", `<ul class="phone-risk-rows"><li><i></i></li></ul>`],
  [".phone-activity-row > i", `<div class="phone-activity-row"><i></i><span>Ran</span></div>`],
  [".phone-segments label > i", `<div class="phone-segments"><label><i></i>Fast</label></div>`],
] as const;

test("a look's square corners leave the phone layout's status dots round", () => {
  wear({ corners: 0 });
  for (const [name, html] of DOTS) {
    const dot = draw(html).querySelector<HTMLElement>("i, .phone-unread");
    const { borderTopLeftRadius, width } = getComputedStyle(dot as HTMLElement);
    expect(parseFloat(borderTopLeftRadius), name).toBeGreaterThanOrEqual(parseFloat(width) / 2);
  }
  const seat = draw(`<div class="phone-account"><span class="phone-seat"></span></div>`);
  const stop = getComputedStyle(seat.querySelector(".phone-seat") as Element, "::after");
  expect(parseFloat(stop.borderTopLeftRadius), ".phone-seat::after").toBeGreaterThanOrEqual(
    parseFloat(stop.width) / 2,
  );
});

test("a look with no lines keeps the amount field's and an unused seat's outlines", () => {
  wear({ lines: 0 });
  const fieldLine = getComputedStyle(document.documentElement)
    .getPropertyValue("--field-line")
    .trim();
  expect(fieldLine, "the look owes an outline").not.toBe("");
  const probe = draw(`<i style="color: ${fieldLine}"></i>`).firstElementChild as Element;
  const outline = getComputedStyle(probe).color;

  const amount = draw(`<label class="phone-amount"><input value="20"></label>`);
  const input = getComputedStyle(amount.querySelector("input") as Element);
  expect(input.borderTopColor, ".phone-amount input").toBe(outline);

  const seat = draw(`<div class="phone-account"><span class="phone-seat"></span></div>`);
  const stop = getComputedStyle(seat.querySelector(".phone-seat") as Element, "::after");
  expect(stop.borderTopColor, ".phone-seat::after").toBe(outline);
});

/** A computed `rgb()` color as `#rrggbb`. */
function hex(color: string): string {
  const [r, g, b] = (color.match(/[\d.]+/g) ?? []).map(Number);
  return `#${[r, g, b].map((v) => (v as number).toString(16).padStart(2, "0")).join("")}`;
}

/** The first painted surface under an element, up to the page. */
function ground(element: Element): string {
  for (let at: Element | null = element; at; at = at.parentElement) {
    const fill = getComputedStyle(at).backgroundColor;
    if (!/^rgba\(.*,\s*0\)$|^transparent$/.test(fill)) return hex(fill);
  }
  throw new Error("Nothing under the words is painted");
}

test("in Light, a Settings page's small words read at least 4.5:1 on what they sit on", () => {
  document.documentElement.setAttribute("data-phone", "");
  document.body.dataset.theme = "light";
  onTestFinished(() => {
    document.documentElement.removeAttribute("data-phone");
    delete document.body.dataset.theme;
  });
  const settings = draw(`<div class="phone-settings">
    <div class="phone-list"><button class="phone-row"><span class="phone-row-words"><span>Intelligence</span><small>3 accounts</small></span></button></div>
    <div class="phone-summary"><span>3 accounts</span><small>as of 9:41</small></div>
    <section class="phone-group">
      <h2 class="phone-label">Studio Mac</h2>
      <p class="phone-note">The crew takes these accounts in order.</p>
      <ul class="phone-list"><li class="phone-account"><div class="phone-account-facts">
        <div class="phone-account-meters"><p>Personal · Pro</p>
          <div class="phone-meter"><span>weekly</span><span class="phone-meter-bar"></span><span class="phone-meter-figure">12%</span><small>resets Jan 14</small></div>
        </div>
        <p class="phone-note">2 saved resets · first expires Jan 14</p>
        <p class="phone-account-sign-in">Sign in again on Studio Mac.</p>
      </div></li></ul>
    </section>
    <div class="phone-heading"><h3>Theme</h3><p>Kept in this browser.</p></div>
    <p class="phone-path">~/Projects/harbour</p>
    <p class="phone-usage-label">This week</p>
    <div class="phone-total"><span>Tokens</span><strong>1.2M</strong><small>since Monday</small></div>
    <div class="phone-counts"><div><span>Tasks</span><strong>12</strong><small>3 today</small></div></div>
    <div class="phone-days-ends"><span>Mon</span><small class="phone-days-peak">Peak 240K</small></div>
    <ul class="phone-list"><li class="phone-run"><p>Nightly sweep</p><small>Ran at 3:00</small></li></ul>
    <dl class="phone-facts"><div><dt>Runs</dt><dd>Every night</dd></div></dl>
  </div>`);
  const words = [...settings.querySelectorAll("*")].filter((element) =>
    [...element.childNodes].some(
      (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
    ),
  );
  expect(words.length).toBeGreaterThan(20);
  for (const element of words) {
    const drawn = contrast(hex(getComputedStyle(element).color), ground(element));
    expect(drawn, element.textContent ?? "").toBeGreaterThanOrEqual(4.5);
  }
});
