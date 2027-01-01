import { createRequire } from "node:module";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";
import { contractChangeFiles } from "../../src/core/connection/contractChanges";
import { LANGUAGE_CATALOGS } from "./axiProcessBuild";
import { scratchDir } from "./scratchDirs";

/** The real record reader entry, bundled as shipped, with the installed SQLite module. */
export function bundleRecordProcess(): Promise<string> {
  return bundleNodeProcess("src/core/recordReads/recordProcess.ts");
}

/** An entry that opens SQLite, bundled into one file this Node runs, with the installed SQLite module. */
export async function bundleNodeProcess(entry: string): Promise<string> {
  const name = `${basename(entry, ".ts")}.mjs`;
  const root = resolve(__dirname, "../..");
  const outDir = scratchDir("infinitary-node-process-");
  const sqlite = pathToFileURL(
    createRequire(join(root, "package.json")).resolve("better-sqlite3"),
  ).href;
  await build({
    configFile: false,
    logLevel: "silent",
    root,
    // Baked in as electron.vite.config.ts does: the bundle has no source
    // folder beside it to list.
    define: { __INF_CONTRACT_CHANGES__: JSON.stringify(contractChangeFiles()) },
    resolve: {
      alias: { "@core": resolve(root, "src/core"), "@shared": resolve(root, "src/shared") },
    },
    ssr: { noExternal: true, target: "node" },
    build: {
      ssr: resolve(root, entry),
      outDir,
      emptyOutDir: false,
      minify: false,
      target: "node24",
      // `ws` guards these optional packages with a try of its own. Under Vitest's
      // NODE_ENV, Vite puts a module that throws as it loads in a missing one's place.
      commonjsOptions: { ignore: ["bufferutil", "utf-8-validate"] },
      rollupOptions: {
        // This builds inside the test's own worker: with the catalogs in it,
        // `src/core/core.boot.test.ts` ran past the 2 GB heap Node gives a
        // process on GitHub's 7 GB Mac.
        external: ["better-sqlite3", LANGUAGE_CATALOGS],
        output: {
          format: "es",
          entryFileNames: name,
          paths: { "better-sqlite3": sqlite },
        },
      },
    },
  });
  return join(outDir, name);
}
