import { formatList } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { englishOf, wordSaid } from "@shared/i18n/said";
import { type GroupRule, type RuleShift, ruleShiftSaid } from "@shared/projectGroups";
import { useEffect, useState } from "react";

/** The titles of some rules under a line that counts them, folded unless the person decides on them here. */
export function RuleTitles({ rules, open }: { rules: readonly GroupRule[]; open?: boolean }) {
  return (
    <details data-group-rules="" open={open}>
      <summary style={{ cursor: "pointer", color: "var(--fg-2)", fontSize: "var(--text-xs)" }}>
        {m.settingsProjectsGroupShowRules({ count: rules.length })}
      </summary>
      <ul
        style={{
          margin: "var(--space-1) 0 0",
          paddingInlineStart: "var(--space-4)",
          fontSize: "var(--text-xs)",
          color: "var(--fg-2)",
          overflowWrap: "anywhere",
        }}
      >
        {rules.map((rule) => (
          <li key={rule.id}>{rule.title}</li>
        ))}
      </ul>
    </details>
  );
}

/**
 * What a change does to who reads which rules, said before the person's yes
 * to it. Projects that start or stop reading the same rules share one list.
 */
export function RuleShifts({ shifts }: { shifts: readonly RuleShift[] }) {
  const alike = new Map<string, RuleShift[]>();
  for (const shift of shifts) {
    const rules = shift.rules.map((rule) => rule.id).join(" ");
    alike.set(rules, [...(alike.get(rules) ?? []), shift]);
  }
  return (
    <div role="status" data-rule-shifts="">
      {[...alike].map(([rules, group]) => (
        <div
          key={rules}
          style={{
            margin: "var(--space-2) 0",
            padding: "var(--space-2) var(--space-3)",
            background: "var(--bg-2)",
            border: "1px solid var(--line-2)",
            borderRadius: "var(--radius-m)",
            fontSize: "var(--text-sm)",
            color: "var(--fg-1)",
            overflowWrap: "anywhere",
          }}
        >
          {group.map((shift) => {
            const said = ruleShiftSaid(shift);
            return (
              <div key={`${shift.project.id} ${shift.shift}`} data-rule-shift={shift.shift}>
                {wordSaid(said) ?? englishOf(said)}
              </div>
            );
          })}
          <RuleTitles rules={group[0]?.rules ?? []} open />
        </div>
      ))}
    </div>
  );
}

/** The names in a sentence's own order and joiner, in mono as project names are. */
export function MemberNames({ names }: { names: readonly string[] }) {
  if (!names.length) return null;
  return (
    <div
      data-group-names=""
      style={{
        fontFamily: "var(--font-mono)",
        fontSize: "var(--text-xs)",
        color: "var(--fg-2)",
        overflowWrap: "anywhere",
      }}
    >
      {formatList(names)}
    </div>
  );
}

const SLOW_MS = 100;

/** True once `busy` has lasted past an instant, so a quick answer never shows as waiting. */
export function useSlow(busy: boolean): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) {
      setSlow(false);
      return;
    }
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, [busy]);
  return busy && slow;
}
