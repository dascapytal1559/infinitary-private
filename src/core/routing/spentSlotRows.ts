import type { ModelSlotsView, SlotModelView } from "@shared/modelSlots";
import type { QuotaSnapshotView } from "@shared/quota";
import { spentWhereServed } from "./spentAllowance";

/**
 * The slot view with each model whose allowance is spent marked, for the
 * Exceptions lane: work naming such a model waits. No account is bound here,
 * so a model is spent only when every account reading for it is.
 */
export function withSpentRows(
  view: ModelSlotsView,
  snapshot: Pick<QuotaSnapshotView, "providers"> | undefined,
  now: number,
): ModelSlotsView {
  if (!snapshot) return view;
  const mark = (row: SlotModelView): SlotModelView => {
    const spent = spentWhereServed({ readings: snapshot.providers, accounts: new Map() }, row, now);
    return spent ? { ...row, spent } : row;
  };
  return { ...view, models: view.models.map(mark), byName: view.byName.map(mark) };
}
