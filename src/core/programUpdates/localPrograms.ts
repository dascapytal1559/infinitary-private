import { ANTIGRAVITY_PROVIDER_ID } from "@shared/antigravity";
import {
  PROGRAM_IDS,
  type ProgramFact,
  type ProgramId,
  type ProgramRunAnswer,
} from "@shared/programUpdates";
import { CLAUDE_PROVIDER_ID, CODEX_PROVIDER_ID } from "@shared/providers";
import { NewestReleases } from "./newestReleases";
import { type InstalledProgram, installedProgram } from "./programsHere";
import { ProgramUpdater } from "./runUpdater";

const PROGRAM_PROVIDERS: Record<ProgramId, string> = {
  "claude-code": CLAUDE_PROVIDER_ID,
  "antigravity-cli": ANTIGRAVITY_PROVIDER_ID,
  "codex-cli": CODEX_PROVIDER_ID,
};

export type LocalProgramsOptions = {
  readProviderModels: (providerId: string) => void;
  /** The stand-in origin for every newest-release read; an unpackaged run's alone. */
  releasesOrigin?: string;
  releases?: NewestReleases;
  updater?: ProgramUpdater;
  installed?: (program: ProgramId) => Promise<InstalledProgram | undefined>;
};

/**
 * This computer's programs, what the `program-updates` orders answer for
 * it: the home asks its own directly, and a computer that runs work
 * answers its home's orders from the same object.
 */
export class LocalPrograms {
  private readonly releases: NewestReleases;
  private readonly updater: ProgramUpdater;

  constructor(private readonly options: LocalProgramsOptions) {
    this.releases =
      options.releases ??
      new NewestReleases(options.releasesOrigin ? { origin: options.releasesOrigin } : {});
    this.updater = options.updater ?? new ProgramUpdater();
  }

  /** Each installed program with its newest release; a program not installed is left out. */
  async facts(): Promise<ProgramFact[]> {
    const read = this.options.installed ?? ((program: ProgramId) => installedProgram(program));
    const facts = await Promise.all(
      PROGRAM_IDS.map(async (program): Promise<ProgramFact | undefined> => {
        const installed = await read(program);
        if (!installed) return undefined;
        const newest = await this.releases.newest(program);
        return { ...installed, ...(newest ? { newest } : {}) };
      }),
    );
    return facts.filter((fact): fact is ProgramFact => fact !== undefined);
  }

  async run(program: ProgramId, path: string): Promise<ProgramRunAnswer> {
    const answer = await this.updater.run(program, path);
    if (answer.ok) this.options.readProviderModels(PROGRAM_PROVIDERS[program]);
    return answer;
  }
}
