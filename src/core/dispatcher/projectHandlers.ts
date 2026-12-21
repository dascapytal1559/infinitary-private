import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import type { CoreServices } from "../coreServices";
import { renameProject } from "./projectRename";
import { previewMove } from "./repositoryMove";

type ProjectHandlers = {
  [C in Extract<CoreInvokeChannel, `inf:projects:${string}`>]: (
    ...args: InvokeRequest<C>
  ) => Promise<InvokeResponse<C>> | InvokeResponse<C>;
};

/** The core dispatcher validates requests and authority before these calls. */
export function projectHandlers(
  services: Pick<
    CoreServices,
    | "taskProtocol"
    | "repos"
    | "tasks"
    | "tagging"
    | "firstmate"
    | "captainPlaces"
    | "projectIcons"
    | "projectGroups"
    | "projectOrganizations"
    | "scheduler"
    | "projectRunbooks"
    | "projectPanels"
  >,
): ProjectHandlers {
  return {
    "inf:projects:list": () => services.taskProtocol.projects(),
    "inf:projects:rename": (projectId, name) => renameProject(services, projectId, name),
    "inf:projects:icon": (hash) => services.projectIcons.read(hash),
    "inf:projects:set-icon": (projectId, source) => services.projectIcons.set(projectId, source),
    "inf:projects:groups": () => services.projectGroups.view(),
    "inf:projects:groups:preview": (ask) =>
      "change" in ask
        ? services.projectGroups.preview(ask.change)
        : previewMove(services, ask.move.repoIds, ask.move.target),
    "inf:projects:groups:set": (change, authority) =>
      services.projectGroups.change(change, authority),
    "inf:projects:name-organization": (id, name) => {
      const was = services.projectGroups.nameOf(id);
      const changed = services.projectGroups.change(
        { op: "change", id, name: name ?? services.projectOrganizations.loginOf(id) ?? was },
        { heard: { from: "window" } },
      );
      return { id, name: changed.name, was };
    },
    "inf:projects:tags": (change) => services.tasks.changeProjectTags(change),
    // Automatic tagging starts after the record opens; until then no check has counts.
    "inf:projects:tag-checks": (read) => services.tagging?.tagger.views(read) ?? [],
    "inf:projects:tag-check": (change) => {
      if (!services.tagging) throw new Error("Infinitary is still starting.");
      return services.tagging.tagger.change(change);
    },
    // The press, never the words, adds the note: the words are the person's own message.
    "inf:projects:suggest-tags": async ({ projectId, words }) => {
      if (!services.tagging) return { ok: false as const, refused: "starting" as const };
      const facts = services.tagging.tagger.suggestion(projectId);
      if (typeof facts === "string") return { ok: false as const, refused: facts };
      const captainPlace = services.captainPlaces.place();
      await services.firstmate.converse({
        text: words,
        captainText: words.trim(),
        tagSuggestion: facts,
        ...(captainPlace ? { captainPlace } : {}),
      });
      return { ok: true as const };
    },
  };
}
