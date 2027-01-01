import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { importMetaOf } from "../helpers/cjsBundle";
import { scratchDir } from "../helpers/scratchDirs";

const require = createRequire(import.meta.url);

/** The core's task browsers and their real host, which every probe starts from. */
const BROWSER_HOST = [
  "export { TaskBrowsers } from './src/core/browser/taskBrowsers';",
  "export { createTaskBrowserHost } from './src/main/host/taskBrowser';",
];

type Asked = { path: string; kind: string };
type Outside = { path: string; external: true };
type Bundler = {
  build: (options: {
    [option: string]: unknown;
    plugins: {
      name: string;
      setup: (build: {
        onResolve: (options: { filter: RegExp }, then: (asked: Asked) => Outside) => void;
      }) => void;
    }[];
  }) => Promise<unknown>;
};

/**
 * One CommonJS file of the app's own source for a journey to load inside
 * Electron's main process: the task browsers and their host, with whatever
 * `exports` adds, or `entry` alone. Gives the file's path.
 *
 * koffi and the Claude SDK find their own files through `import.meta.url`,
 * which here names the bundle: inlined, koffi throws as the bundle loads and
 * the SDK's settings resolver throws when it is called. Each stays
 * its own module, named by its full path because the bundle sits outside the
 * repository; `import()` takes that path only as a URL on Windows, and
 * `require` takes no URL.
 *
 * The journey chooser reads no import from the text above, so the areas below
 * name what the bundle holds: the task browsers, their host, and what those two
 * bring in for themselves. The rest of the bundle is what the whole app shares,
 * such as `hostEnv.ts`, `paths.ts` and `src/shared/`: declaring it would run
 * every journey here for changes that have nothing to do with a browser, and
 * take some past the chooser's cap.
 *
 * @journey-area src/core/browser/
 * @journey-area src/main/host/chrome/
 * @journey-area src/main/host/endingWithFrame.ts
 * @journey-area src/main/host/engineChoice.ts
 * @journey-area src/main/host/offscreenInput.ts
 * @journey-area src/main/host/openingWindows.ts
 * @journey-area src/main/host/pageClipboard.ts
 * @journey-area src/main/host/pageDocument.ts
 * @journey-area src/main/host/pageField.ts
 * @journey-area src/main/host/pageChoose.ts
 * @journey-area src/main/host/pageGuard.ts
 * @journey-area src/main/host/pageHold.ts
 * @journey-area src/main/host/pageLeaving.ts
 * @journey-area src/main/host/pagePrompt.ts
 * @journey-area src/main/host/pageProtocol.ts
 * @journey-area src/main/host/pageStill.ts
 * @journey-area src/main/host/pngCrop.ts
 * @journey-area src/main/host/pointerArrival.ts
 * @journey-area src/main/host/taskBrowser.ts
 * @journey-area src/main/host/taskBrowserFrames.ts
 * @journey-area src/main/host/wheelScroll.ts
 * @journey-area src/main/lifecycle.ts
 * @journey-area src/core/placed/execFailure.ts
 * @journey-area src/core/placed/folderHolders.ts
 * @journey-area src/core/placed/linuxProcesses.ts
 * @journey-area src/core/placed/macFootprints.ts
 * @journey-area src/core/placed/processResources.ts
 * @journey-area src/core/placed/processRoots.ts
 * @journey-area src/core/placed/sharedPass.ts
 * @journey-area src/core/placed/startingApps.ts
 * @journey-area src/core/placed/windowsProcesses.ts
 * @journey-area src/core/programThread.ts
 * @journey-area src/core/keptProfiles.ts
 * @journey-area src/core/pngRows.ts
 * @journey-area src/core/policy/readPolicy.ts
 */
export async function bundleBrowserHost({
  exports = [],
  entry,
}: {
  exports?: string[];
  entry?: string;
} = {}): Promise<string> {
  const { build } = createRequire(require.resolve("vite"))("esbuild") as Bundler;
  const outfile = join(scratchDir("infinitary-browser-host-"), "probe.cjs");
  await build({
    ...(entry
      ? { entryPoints: [entry] }
      : {
          stdin: {
            contents: [...BROWSER_HOST, ...exports].join("\n"),
            resolveDir: process.cwd(),
            loader: "ts",
          },
        }),
    bundle: true,
    platform: "node",
    format: "cjs",
    define: importMetaOf(outfile),
    external: ["electron"],
    tsconfig: "tsconfig.node.json",
    outfile,
    logLevel: "error",
    plugins: [
      {
        name: "finds-its-own-files",
        setup(build) {
          build.onResolve(
            { filter: /^(koffi|@anthropic-ai\/claude-agent-sdk)$/ },
            ({ path, kind }) => {
              const file = require.resolve(path);
              return {
                path: kind === "dynamic-import" ? pathToFileURL(file).href : file,
                external: true,
              };
            },
          );
        },
      },
    ],
  });
  return outfile;
}
