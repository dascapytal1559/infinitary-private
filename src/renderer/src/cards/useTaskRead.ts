import { useEffect, useState } from "react";
import { appReadExecutor } from "../plugins/reads/appExecutor";

/**
 * One task's read, kept current by the app's read executor: null until it
 * answers, and how many times it failed since it last did.
 */
export function useTaskRead<T>(
  name: "tasks.detail" | "tasks.crewmate" | "tasks.crewmate.live" | "tasks.thread",
  taskId: string,
): { value: T | null; failures: number } {
  const [read, setRead] = useState<{ taskId: string; value: T | null; failures: number }>({
    taskId,
    value: null,
    failures: 0,
  });
  useEffect(() => {
    setRead({ taskId, value: null, failures: 0 });
    return appReadExecutor().subscribe(
      name,
      { id: taskId },
      {
        onValue: (value) => setRead({ taskId, value: value as T, failures: 0 }),
        onError: () => setRead((now) => ({ ...now, failures: now.failures + 1 })),
      },
    );
  }, [name, taskId]);
  return read.taskId === taskId ? read : { value: null, failures: 0 };
}
