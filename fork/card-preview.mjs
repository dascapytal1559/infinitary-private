#!/usr/bin/env node
// Draws a card body's HTML file as the app's card frame does, without Vitest or the app:
//   node fork/card-preview.mjs <body.html> [--only <selector>] [--width <px>,<px>] [--out <folder>]
// It writes each theme's page and, with the installed Playwright Chromium, a picture at each width.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { enableCompileCache, registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

// Stripping the message catalog's types costs about 80 MiB; kept compiled, only a first run pays it.
enableCompileCache();

const root = new URL("../", import.meta.url);

// The app's modules are written for Vite: resolve its alias, extensionless paths and `?raw` imports.
registerHooks({
  resolve(specifier, context, next) {
    const path = specifier.startsWith("@shared/")
      ? new URL(`src/shared/${specifier.slice("@shared/".length)}`, root).href
      : specifier;
    if (path.endsWith("?raw")) {
      return { url: new URL(path, context.parentURL).href, shortCircuit: true };
    }
    try {
      return next(path, context);
    } catch (error) {
      for (const ending of [".ts", "/index.ts"]) {
        try {
          return next(path + ending, context);
        } catch {}
      }
      throw error;
    }
  },
  load(url, context, next) {
    if (url.endsWith("?raw")) {
      const text = readFileSync(fileURLToPath(url.slice(0, -"?raw".length)), "utf8");
      return { format: "module", source: `export default ${JSON.stringify(text)}`, shortCircuit: true };
    }
    // package.json names no module type, so Node would read these as CommonJS.
    return next(url, url.endsWith(".ts") ? { ...context, format: "module-typescript" } : context);
  },
});

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    only: { type: "string" },
    // The frame's width inside an 800 px card, and inside a 375 px phone's.
    width: { type: "string", default: "758,335" },
    out: { type: "string" },
  },
});
const [file] = positionals;
if (!file) {
  console.error(
    "usage: node fork/card-preview.mjs <body.html> [--only <selector>] [--width <px>,<px>] [--out <folder>]",
  );
  process.exit(2);
}

const { cardBodyMarkup } = await import("../src/shared/cardBodyMarkup.ts");
const { cardStylesheet } = await import("../src/renderer/src/cards/prototypeSrcdoc.ts");
const { buildFrameDocument, frameFontUrl } = await import("../src/shared/plugins/frameDocument.ts");
const { fontDeclarations, fontStyleRule, scriptOrder } = await import("../src/shared/fonts.ts");

const fonts = new URL("src/renderer/src/design/assets/fonts/", root);
// The app serves its typefaces over its own scheme, and a file page may not load a font file, so they ride inline.
const style = cardStylesheet().replaceAll(
  new RegExp(`${frameFontUrl("")}([\\w.-]+)`, "g"),
  (_url, name) => `data:font/woff2;base64,${readFileSync(new URL(name, fonts), "base64")}`,
);
// The window's font fallbacks follow its computer's languages, which decide line heights; macOS lists them here.
const languages =
  process.platform === "darwin"
    ? execFileSync("defaults", ["read", "-g", "AppleLanguages"], { encoding: "utf8" }).match(/[\w-]{2,}/g)
    : [];
const fontRule = fontStyleRule(fontDeclarations({}, scriptOrder("en", languages ?? [])));
const { html } = cardBodyMarkup(readFileSync(file, "utf8"));
const out = resolve(values.out ?? mkdtempSync(join(tmpdir(), "card-preview-")));
mkdirSync(out, { recursive: true });
const base = pathToFileURL(`${dirname(resolve(file))}/`).href;

const pages = ["dark", "light"].map((theme) => {
  const path = join(out, `${theme}.html`);
  const page = buildFrameDocument({
    // The body's own scripts run, as on the app's mount, and nothing reaches the network.
    csp: "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: file:; media-src data: file:; font-src data:",
    theme,
    // The surface is the card's, which the app draws behind the frame.
    style: `${style}\n${fontRule}\nhtml { background: var(--surface-card); }`,
    html,
  });
  // A picture the body names beside itself still loads from the output folder.
  writeFileSync(path, page.replace("<head>", () => `<head>\n<base href="${base}">`));
  console.log(path);
  return { theme, path };
});

const { chromium } = await import("@playwright/test");
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const width of values.width.split(",").map(Number)) {
    await page.setViewportSize({ width, height: 600 });
    for (const { theme, path } of pages) {
      await page.goto(pathToFileURL(path).href);
      await page.evaluate(() => document.fonts.ready);
      const picture = join(out, `${width}-${theme}.png`);
      if (values.only) await page.locator(values.only).first().screenshot({ path: picture });
      else await page.screenshot({ path: picture, fullPage: true });
      console.log(picture);
    }
  }
} finally {
  await browser.close();
}
