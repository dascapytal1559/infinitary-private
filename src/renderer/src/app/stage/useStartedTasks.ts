import type { TaskDetail } from "@shared/tasks";
import { useEffect, useMemo, useState } from "react";
import { useTaskThreadHome } from "../../cards/useAnnotationHome";
import { appReadExecutor } from "../../plugins/reads/appExecutor";
import { useShellStore } from "../store";

/**
 * Which of the stack's records are of a started task, so their record takes a
 * thread. It reads the record's own read, so the stage has the answer by the
 * time it shows the record.
 */
export function useStartedTasks(taskIds: readonly string[]): ReadonlySet<string> {
  const supported = useTaskThreadHome();
  const key = supported ? taskIds.join("\n") : "";
  const [started, setStarted] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (!key) return;
    const stops = key.split("\n").map((id) =>
      appReadExecutor().subscribe(
        "tasks.detail",
        { id },
        {
          onValue: (value) => {
            const now = (value as TaskDetail).startedAt !== null;
            setStarted((was) => (was[id] === now ? was : { ...was, [id]: now }));
          },
          onError: () => {},
        },
      ),
    );
    return () => {
      for (const stop of stops) stop();
    };
  }, [key]);
  return useMemo(
    () => new Set(key ? key.split("\n").filter((id) => started[id]) : []),
    [key, started],
  );
}

/** What the stage holds of its records' threads: which take one, which the captain folded, and the fold itself. */
export function useRecordThreads() {
  const records = useShellStore((s) => s.records);
  return {
    threadTasks: useStartedTasks(
      records.flatMap((record) => ("taskId" in record ? [record.taskId] : [])),
    ),
    foldedRecordThreads: useShellStore((s) => s.foldedRecordThreads),
    setRecordThread: useShellStore((s) => s.setRecordThread),
  };
}
