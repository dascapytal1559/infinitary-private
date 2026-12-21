import { useEffect } from "react";
import { type OpenItem, type SectionWithItems, withPlace } from "../app/onScreen";
import { useShellStore } from "../app/store";

const report = (change: Parameters<typeof withPlace>[1]) =>
  useShellStore.setState((s) => ({ onScreen: withPlace(s.onScreen, change) }));

/** The Settings card says which page it draws; null while it draws none. */
export function useReportSettingsPage(section: string | undefined, name: string | undefined): void {
  useEffect(() => {
    if (section === undefined || name === undefined) return;
    report({ page: { section, name } });
    return () => report({ page: null });
  }, [section, name]);
}

/** A page says which one item is open on it: null for none, and for a new one not saved yet. */
export function useReportOpenItem(section: SectionWithItems, item: OpenItem | null): void {
  const { id, title } = item ?? {};
  useEffect(() => {
    if (id === undefined || title === undefined) return;
    report({ item: { section, id, title } });
    return () => report({ item: null });
  }, [section, id, title]);
}
