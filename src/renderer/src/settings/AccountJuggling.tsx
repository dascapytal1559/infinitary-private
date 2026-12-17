import { curveCorners, curveTurns, type JugglingDot, jugglingDots } from "@shared/accountJuggling";
import type { AccountView } from "@shared/accounts";
import { claudeAccountNames } from "@shared/claudeAccountPlaces";
import * as m from "@shared/i18n/messages.generated";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { type QuotaProviderView, servedProviderOf } from "@shared/quota";
import { EXPIRY_WEIGHT_START_DAYS, FLAGSHIP_RESERVE_FLOOR_PERCENT } from "@shared/quotaSignals";
import type React from "react";
import { ForkBadge } from "./forkSettings";

/**
 * Settings -> Intelligence -> Account juggling (docs/subscriptions-tab.md,
 * "Account juggling"): the rules that pick the account that pays for a model,
 * the carve-outs, and the scoring curve with a dot for each account at its
 * own reset. It shows what the ranking does and takes no setting.
 */

const LABEL_STYLE: React.CSSProperties = {
  fontSize: "var(--text-xs)",
  fontWeight: 500,
  letterSpacing: "var(--tracking-label)",
  textTransform: "uppercase",
  color: "var(--fg-3)",
  padding: "14px 0 10px",
  borderTop: "1px solid var(--line-1)",
};

const LIST_STYLE: React.CSSProperties = {
  margin: "0 0 16px",
  padding: 0,
  maxWidth: "none",
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr)",
  gap: 8,
};

const ITEM_STYLE: React.CSSProperties = {
  listStyle: "none",
  margin: 0,
  maxWidth: "none",
  padding: 0,
  display: "flex",
  gap: 10,
  fontSize: "var(--text-base)",
  lineHeight: "21px",
  color: "var(--fg-1)",
};

/** The drawing's own units: it scales whole, so these are never pixels. */
const WIDTH = 600;
const HEIGHT = 192;
const PLOT_LEFT = 22;
const PLOT_RIGHT = 590;
const BASELINE = 168;
const WEIGHT_UNIT = 11;
/** The width a dot's two-line label takes, with room beside it. */
const LABEL_WIDTH = 84;
const LABEL_TIER = 30;

const xOf = (days: number) =>
  PLOT_LEFT +
  ((EXPIRY_WEIGHT_START_DAYS - Math.min(EXPIRY_WEIGHT_START_DAYS, Math.max(0, days))) /
    EXPIRY_WEIGHT_START_DAYS) *
    (PLOT_RIGHT - PLOT_LEFT);
const yOf = (weight: number) => BASELINE - weight * WEIGHT_UNIT;
const times = (weight: number, digits = 0) => `×${Number(weight.toFixed(digits))}`;

type PlacedDot = JugglingDot & { x: number; y: number; end: boolean; tier: number };

/** Where each dot and its label go: labels on the left of a dot once the line climbs, and a higher tier where two would touch. */
function placeDots(dots: readonly JugglingDot[]): PlacedDot[] {
  const taken: { from: number; to: number; tier: number }[] = [];
  return [...dots]
    .sort((a, b) => b.days - a.days)
    .map((dot) => {
      const x = xOf(dot.days);
      const end = dot.weight >= 2;
      const from = end ? x + 5 - LABEL_WIDTH : x - 5;
      const to = from + LABEL_WIDTH;
      let tier = 0;
      while (taken.some((box) => box.tier === tier && box.from < to && from < box.to)) tier += 1;
      taken.push({ from, to, tier });
      return { ...dot, x, y: yOf(dot.weight), end, tier };
    });
}

function Curve({ dots }: { dots: readonly JugglingDot[] }) {
  const turns = curveTurns();
  const corners = curveCorners();
  const placed = placeDots(dots);
  const two = turns[1];
  const days = [7, 6, 5, 4, 3, 2];
  const path = corners
    .map((corner, index) => `${index === 0 ? "M" : "L"}${xOf(corner.days)} ${yOf(corner.weight)}`)
    .join("");
  const label = [
    m.settingsAccountJugglingCurveLabel({
      one: times(turns[0]?.weight ?? 1),
      two: times(turns[1]?.weight ?? 2),
      ten: times(turns[2]?.weight ?? 10),
    }),
    ...placed.map((dot) =>
      m.settingsAccountJugglingDotLabel({ name: dot.name, weight: times(dot.weight, 2) }),
    ),
  ].join(" ");
  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      width="100%"
      role="img"
      aria-label={label}
      data-account-juggling-curve=""
      style={{
        display: "block",
        width: "100%",
        maxWidth: "100%",
        height: "auto",
        margin: "0 0 14px",
      }}
    >
      {two && (
        <rect
          x={xOf(two.days)}
          y={yOf(10) - 14}
          width={PLOT_RIGHT - xOf(two.days)}
          height={BASELINE - yOf(10) + 14}
          fill="var(--accent-dim)"
        />
      )}
      <line
        x1={PLOT_LEFT}
        y1={BASELINE}
        x2={PLOT_RIGHT}
        y2={BASELINE}
        stroke="var(--line-2)"
        strokeWidth={1}
      />
      {turns.map((turn) => (
        <line
          key={turn.days}
          x1={xOf(turn.days)}
          y1={yOf(turn.weight)}
          x2={xOf(turn.days)}
          y2={BASELINE}
          stroke="var(--accent)"
          strokeWidth={1}
          strokeDasharray="2 3"
        />
      ))}
      {days.map((day) => (
        <text
          key={day}
          x={xOf(day)}
          y={BASELINE + 20}
          fill={day === 7 || day === 2 ? "var(--fg-1)" : "var(--fg-3)"}
          fontSize={11}
          textAnchor="middle"
          fontFamily="var(--font-mono)"
        >
          {m.settingsAccountJugglingAxisDays({ count: String(day) })}
        </text>
      ))}
      <text
        x={xOf(1)}
        y={BASELINE + 20}
        fill="var(--fg-1)"
        fontSize={11}
        textAnchor="middle"
        fontFamily="var(--font-mono)"
      >
        {m.settingsAccountJugglingAxisHours({ count: "24" })}
      </text>
      <text
        x={PLOT_RIGHT}
        y={BASELINE + 20}
        fill="var(--fg-3)"
        fontSize={11}
        textAnchor="end"
        fontFamily="var(--font-mono)"
      >
        {m.settingsAccountJugglingAxisReset()}
      </text>
      <path
        d={path}
        fill="none"
        stroke="var(--accent)"
        strokeWidth={2.5}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {turns.map((turn, index) => (
        <g key={turn.days}>
          <circle
            cx={xOf(turn.days)}
            cy={yOf(turn.weight)}
            r={4.5}
            fill="var(--bg-1)"
            stroke="var(--accent)"
            strokeWidth={2.5}
          />
          <text
            x={xOf(turn.days) + (index === 0 ? -2 : 2)}
            y={yOf(turn.weight) - 12}
            fill="var(--accent)"
            fontSize={15}
            fontWeight={700}
            textAnchor={index === 0 ? "start" : "end"}
            fontFamily="var(--font-mono)"
            data-curve-turn={times(turn.weight)}
          >
            {times(turn.weight)}
          </text>
        </g>
      ))}
      {placed.map((dot) => {
        const anchor = dot.end ? "end" : "start";
        const textX = dot.end ? dot.x + 5 : dot.x - 5;
        const top = dot.y - 26 - dot.tier * LABEL_TIER;
        return (
          <g key={dot.accountId} data-curve-dot={dot.accountId}>
            <circle
              cx={dot.x}
              cy={dot.y}
              r={5}
              fill="var(--fg-1)"
              stroke="var(--bg-1)"
              strokeWidth={2}
            />
            <text x={textX} y={top} fill="var(--fg-1)" fontSize={12} textAnchor={anchor}>
              {dot.name}
            </text>
            <text
              x={textX}
              y={top + 14}
              fill="var(--fg-2)"
              fontSize={11}
              textAnchor={anchor}
              fontFamily="var(--font-mono)"
            >
              {times(dot.weight, 2)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function Rule({ number, children }: { number: number; children: React.ReactNode }) {
  return (
    <li style={ITEM_STYLE}>
      <span
        style={{
          fontFamily: "var(--font-mono)",
          fontSize: "var(--text-sm)",
          color: "var(--fg-3)",
          width: 12,
          flex: "none",
        }}
      >
        {number}
      </span>
      <span style={{ minWidth: 0 }}>{children}</span>
    </li>
  );
}

function CarveOut({ children, where }: { children: React.ReactNode; where?: string }) {
  return (
    <li style={ITEM_STYLE}>
      <span
        aria-hidden="true"
        style={{ width: 12, flex: "none", display: "flex", alignItems: "center", height: 21 }}
      >
        <span style={{ width: 5, height: 5, borderRadius: "50%", background: "var(--fg-3)" }} />
      </span>
      <span style={{ minWidth: 0, display: "flex", flexWrap: "wrap", gap: "0 10px" }}>
        <span>{children}</span>
        {where ? (
          <span style={{ fontSize: "var(--text-sm)", color: "var(--fg-3)" }}>{where}</span>
        ) : null}
      </span>
    </li>
  );
}

export function AccountJuggling({
  accounts,
  rows,
  now,
}: {
  accounts: readonly AccountView[];
  rows: readonly QuotaProviderView[];
  now: number;
}) {
  const names = claudeAccountNames(accounts);
  const nameOf = (row: QuotaProviderView) =>
    (servedProviderOf(row.provider) === CLAUDE_PROVIDER_ID && row.accountId !== undefined
      ? names.get(row.accountId)
      : undefined) ??
    row.accountLabel ??
    row.label;
  const artifact = accounts.find((account) => account.artifactAccount);
  const artifactName = artifact ? names.get(artifact.id) : undefined;
  return (
    <section
      aria-label={m.settingsAccountJugglingHeading()}
      className="fm-subs-disclose"
      data-account-juggling=""
      style={{ padding: "12px 18px 14px" }}
    >
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px 12px" }}>
        <span
          style={{
            fontSize: "var(--text-base)",
            fontWeight: 500,
            color: "var(--fg-1)",
            display: "inline-flex",
            alignItems: "center",
          }}
        >
          {m.settingsAccountJugglingHeading()}
          <ForkBadge />
        </span>
        {names.size > 0 ? (
          <span
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: "var(--text-xs)",
              color: "var(--fg-3)",
            }}
          >
            {m.settingsAccountJugglingClaudeCount({ count: names.size })}
          </span>
        ) : null}
      </div>
      <p
        style={{
          margin: "6px 0 14px",
          fontSize: "var(--text-sm)",
          lineHeight: 1.5,
          color: "var(--fg-2)",
          maxWidth: "none",
        }}
      >
        {m.settingsAccountJugglingIntro()}
      </p>
      <div style={LABEL_STYLE}>{m.settingsAccountJugglingRules()}</div>
      <ol style={LIST_STYLE}>
        <Rule number={1}>{m.settingsAccountJugglingRuleOne()}</Rule>
        <Rule number={2}>{m.settingsAccountJugglingRuleTwo()}</Rule>
        <Rule number={3}>{m.settingsAccountJugglingRuleThree()}</Rule>
        <Rule number={4}>{m.settingsAccountJugglingRuleFour()}</Rule>
      </ol>
      <div style={LABEL_STYLE}>{m.settingsAccountJugglingCarveOuts()}</div>
      <ul style={LIST_STYLE}>
        <CarveOut where={m.settingsAccountJugglingDirectWhere()}>
          {m.settingsAccountJugglingDirect()}
        </CarveOut>
        <CarveOut>
          {m.settingsAccountJugglingReserve({ percent: String(FLAGSHIP_RESERVE_FLOOR_PERCENT) })}
        </CarveOut>
        {artifactName ? (
          <CarveOut>{m.settingsAccountJugglingArtifacts({ account: artifactName })}</CarveOut>
        ) : null}
      </ul>
      <div style={LABEL_STYLE}>{m.settingsAccountJugglingCurve()}</div>
      <Curve dots={jugglingDots(rows, now, nameOf)} />
    </section>
  );
}
