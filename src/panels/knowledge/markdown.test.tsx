import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { pickFrom, seededRandom } from "../../../tests/helpers/seededRandom";
import { Markdown } from "./markdown";

// The approved readable-rule plan: a rule's body is drawn from a safe markdown
// subset (paragraphs, lists, bold, inline code, tables) "through a small
// renderer that passes no raw HTML". The captain then asked for headings in it:
// "a markdown format for overview so we can have heading detail heading
// detail", and for a runbook's guide, drawn by the same renderer: "i expect
// runbook to render markdown for Guide", then for its other files: "ensure md
// are rendered where appropraite". Two rules hold for any body:
// - nothing it says becomes page markup beyond those elements;
// - drawing it loses none of its words.

const drawn = (source: string) => renderToStaticMarkup(<Markdown source={source} />);
/** A runbook's file, its https links drawn as Settings draws them. */
const asFile = (source: string) =>
  renderToStaticMarkup(
    <Markdown
      source={source}
      file
      link={(address, words) =>
        address.startsWith("https://") ? <a href={address}>{words}</a> : null
      }
    />,
  );
const inside = (markup: string) => `<div class="fm-kb-md">${markup}</div>`;

const SEED = 0x1214;
const CASES = 4000;

const TOKENS = [
  "release",
  "review",
  "Überprüfung",
  "計画",
  " ",
  " ",
  " ",
  "\n",
  "\n",
  "\n\n",
  "  ",
  "- ",
  "\n- ",
  "\n  - ",
  "\n  ",
  "# ",
  "\n## ",
  "\n####### ",
  "#",
  // A table whose rows are wider and narrower than its head.
  "\n| merge |\n|---|\n| check | 計画 |\n",
  "\n```\n",
  "\n> ",
  "---\nname: ",
  "* ",
  "*",
  "3. ",
  "**",
  "`",
  "|",
  "\\|",
  "---",
  "|---|---|\n",
  ":",
  "<script>",
  "</p>",
  "<img src=x onerror=alert(1)>",
  "[link](javascript:alert(1))",
  "&amp;",
  '"',
];

function bodyOf(next: () => number): string {
  return Array.from({ length: 1 + Math.floor(next() * 40) }, () => pickFrom(next, TOKENS)).join("");
}

const letters = (text: string) => text.match(/\p{L}/gu)?.join("") ?? "";

/** What a reader sees: the markup without its tags, entities read back. */
const shown = (markup: string) =>
  markup
    .replace(/<[^>]*>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&");

const ALLOWED =
  /^<(?:div class="fm-kb-md"|li value="\d+"|br\/|(?:h4|h5|h6|p|ul|ol|li|blockquote|pre|strong|code|table|thead|tbody|tr|th|td)|\/(?:div|h4|h5|h6|p|ul|ol|li|blockquote|pre|strong|code|table|thead|tbody|tr|th|td))>$/;

describe("a rule's drawn body", () => {
  it("draws the rule card's table, list, bold and code", () => {
    expect(
      drawn(
        [
          "Sign in through the **vault**, never by hand:",
          "",
          "| Page | Browser |",
          "|---|---|",
          "| Public | the task's |",
          "",
          "- Sign out first.",
          "- Run `check-signed-out`.",
        ].join("\n"),
      ),
    ).toBe(
      inside(
        "<p>Sign in through the <strong>vault</strong>, never by hand:</p>" +
          "<table><thead><tr><th>Page</th><th>Browser</th></tr></thead>" +
          "<tbody><tr><td>Public</td><td>the task&#x27;s</td></tr></tbody></table>" +
          "<ul><li>Sign out first.</li><li>Run <code>check-signed-out</code>.</li></ul>",
      ),
    );
  });

  it("keeps a numbered list's numbers, nesting and its lines apart", () => {
    expect(drawn("3. Build.\n   then test.\n   - on the Mac\n4. Merge.")).toBe(
      inside(
        '<ol><li value="3">Build.<br/>then test.<ul><li>on the Mac</li></ul></li>' +
          '<li value="4">Merge.</li></ol>',
      ),
    );
  });

  it("keeps a line that follows a nested list below it", () => {
    expect(drawn("- Sign out.\n  - on every account\n  then sign back in.")).toBe(
      inside("<ul><li>Sign out.<ul><li>on every account</li></ul>then sign back in.</li></ul>"),
    );
  });

  it("draws each heading over the detail it heads, one level under the rule's title", () => {
    expect(
      drawn(
        [
          "# Before a release",
          "Run the whole test suite first.",
          "## Sign-off",
          "Wait for **two** reviewers.",
          "",
          "### Never",
          "Publish on a Friday.",
          "#### Not even `hotfixes` ##",
        ].join("\n"),
      ),
    ).toBe(
      inside(
        "<h4>Before a release</h4><p>Run the whole test suite first.</p>" +
          "<h5>Sign-off</h5><p>Wait for <strong>two</strong> reviewers.</p>" +
          "<h6>Never</h6><p>Publish on a Friday.</p>" +
          "<h6>Not even <code>hotfixes</code></h6>",
      ),
    );
  });

  it("keeps a hash with no space or no words after it as text", () => {
    expect(drawn("#release\n#\n####### seven")).toBe(
      inside("<p>#release<br/>#<br/>####### seven</p>"),
    );
  });

  it("keeps a pipe that is escaped or inside code within its cell", () => {
    expect(drawn("| Run | Say |\n|---|---|\n| `a | b` | yes \\| no | extra |")).toBe(
      inside(
        "<table><thead><tr><th>Run</th><th>Say</th><th></th></tr></thead>" +
          "<tbody><tr><td><code>a | b</code></td><td>yes | no</td><td>extra</td></tr></tbody></table>",
      ),
    );
  });

  it("shows HTML and unpaired marks as the text they are", () => {
    expect(drawn('<b onclick="x()">**never</b> `merge')).toBe(
      inside("<p>&lt;b onclick=&quot;x()&quot;&gt;**never&lt;/b&gt; `merge</p>"),
    );
  });

  it("draws a guide's quote, and its commands with their own lines, spaces and marks", () => {
    expect(
      drawn(
        [
          "> You are packing for **tomorrow**.",
          "> > - Say which orders wait.",
          "",
          "```sh",
          "cd ~/shop",
          "  # **four** minutes",
          "",
          "- not a list",
          "```",
          "1. Check it:",
          "   ```",
          "   tail -1 log",
          "   ```",
          "2. Say so.",
        ].join("\n"),
      ),
    ).toBe(
      inside(
        "<blockquote><p>You are packing for <strong>tomorrow</strong>.</p>" +
          "<ul><li>Say which orders wait.</li></ul></blockquote>" +
          "<pre><code>cd ~/shop\n  # **four** minutes\n\n- not a list</code></pre>" +
          '<ol><li value="1">Check it:<pre><code>tail -1 log</code></pre></li>' +
          '<li value="2">Say so.</li></ol>',
      ),
    );
  });

  it("keeps a code block that never closes as text", () => {
    expect(drawn("```sh\ncd ~/shop")).toBe(inside("<p>```sh<br/>cd ~/shop</p>"));
  });

  it("sets the keys a skill's file opens with apart from its words", () => {
    expect(drawn("---\nname: evening\ndescription: >-\n  Closes the shop.\n---\n\n# Evening")).toBe(
      inside(
        "<pre><code>name: evening\ndescription: &gt;-\n  Closes the shop.</code></pre><h4>Evening</h4>",
      ),
    );
  });

  it("runs a file's wrapped lines on, with a mark that wraps too, and keeps its paragraphs", () => {
    const source =
      "Read each order, and **flag\none** with no address.\n\n- Pack the prints\n  flat.\n- Then rest.";
    expect(renderToStaticMarkup(<Markdown source={source} file />)).toBe(
      inside(
        "<p>Read each order, and <strong>flag one</strong> with no address.</p>" +
          "<ul><li>Pack the prints flat.</li><li>Then rest.</li></ul>",
      ),
    );
  });

  it("draws a file's links, italics and dividers, and keeps other uses of their marks", () => {
    expect(
      asFile(
        [
          "*Source:* [the `STRATEGY.md` page](https://example.com/s_(2)), *under **Taste***.",
          "---",
          "",
          "- Raw notes: [posts](kun-sources/posts.md), `a*b*c`, src/*.ts and *.md",
          "- 2 * 3 * 4, ![a chart](https://example.com/chart.png)",
        ].join("\n"),
      ),
    ).toBe(
      inside(
        '<p><em>Source:</em> <a href="https://example.com/s_(2)">the <code>STRATEGY.md</code> page</a>, ' +
          "<em>under <strong>Taste</strong></em>.</p><hr/>" +
          "<ul><li>Raw notes: [posts](kun-sources/posts.md), <code>a*b*c</code>, src/*.ts and *.md</li>" +
          "<li>2 * 3 * 4, ![a chart](https://example.com/chart.png)</li></ul>",
      ),
    );
  });

  it("keeps a rule's links, single stars and dashes as its writer typed them", () => {
    expect(drawn("*Never* open [this](https://example.com).\n\n---")).toBe(
      inside("<p>*Never* open [this](https://example.com).</p><p>---</p>"),
    );
  });

  it.each([
    ["a rule", drawn, /^$/],
    ["a file", asFile, /^<(?:\/?em|hr\/)>$/],
  ])("turns no body of %s into other markup and drops none of its words", (_kind, draw, also) => {
    const next = seededRandom(SEED);
    for (let run = 0; run < CASES; run++) {
      const source = bodyOf(next);
      const markup = draw(source);
      const label = `seed ${SEED} run ${run}: ${JSON.stringify(source)}`;
      expect(
        (markup.match(/<[^>]*>/g) ?? []).filter((tag) => !ALLOWED.test(tag) && !also.test(tag)),
        label,
      ).toEqual([]);
      expect(letters(shown(markup)), label).toBe(letters(source));
    }
  });
});
