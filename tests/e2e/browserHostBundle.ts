import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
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
 * which a CommonJS bundle leaves empty: inlined, koffi throws as the bundle
 * loads and the SDK's settings resolver throws when it is called. Each stays
 * its own module, named by its full path because the bundle sits outside the
 * repository; `import()` takes that path only as a URL on Windows, and
 * `require` takes no URL.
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
    external: ["electron"],
    tsconfig: "tsconfig.node.json",
    outfile,
    // esbuild warns of the one `import.meta` left, in the Windows path helper, which no journey calls.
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
