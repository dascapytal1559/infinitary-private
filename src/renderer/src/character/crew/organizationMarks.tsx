import type { ProjectLabels } from "@shared/preferences";
import { groupInitials } from "@shared/projectIcon";
import { useMemo, useRef, useState } from "react";
import { ProjectIcon } from "../../app/ProjectIcon";
import type { CrewColors } from "./crewmate";
import { writeStyle } from "./domWrites";
import type { OrganizationMark } from "./orbitFrame";
import { SUN_ICON_PX } from "./projectSuns";

/**
 * The mark round a project group's projects (docs/crew-orbits.md,
 * "Project groups"): a faint ring through their crews' centers, a wash of
 * light behind them, and the group's icon or its name.
 */

/** The wash's reach past the crews, and its strength at the middle. */
const WASH = { pastPx: 20, alpha: 0.09 } as const;
const RING_ALPHA = 0.4;
/** Screen px: clear air each side of a name or icon inside the ring, and how far under the crews one that does not fit stands. */
const NAME = { clearPx: 14, underPx: 36 } as const;

/** The washes and rings, on the far canvas under the suns; a ring's line keeps one screen pixel at any scene scale. */
export function paintOrganizations(
  ctx: CanvasRenderingContext2D,
  organizations: readonly OrganizationMark[],
  cx: number,
  cy: number,
  scale: number,
  colors: CrewColors,
): void {
  const accent = colors.accent.join(",");
  for (const { x, y, ring, reach, light = 1 } of organizations) {
    const radius = reach + WASH.pastPx;
    const wash = ctx.createRadialGradient(cx + x, cy + y, 0, cx + x, cy + y, radius);
    wash.addColorStop(0, `rgba(${accent},${WASH.alpha * light})`);
    wash.addColorStop(1, `rgba(${accent},0)`);
    ctx.fillStyle = wash;
    ctx.fillRect(cx + x - radius, cy + y - radius, radius * 2, radius * 2);
    ctx.strokeStyle = `rgba(${accent},${RING_ALPHA * light})`;
    ctx.lineWidth = 1 / scale;
    ctx.beginPath();
    ctx.arc(cx + x, cy + y, ring, 0, Math.PI * 2);
    ctx.stroke();
  }
}

/** How far under its ring's middle a name or icon `width` px wide stands, screen px: nothing while the ring has room for it. */
export function organizationNameDrop(
  { ring, below }: Pick<OrganizationMark, "ring" | "below">,
  width: number,
  scale: number,
): number {
  return ring * scale >= width / 2 + NAME.clearPx ? 0 : below * scale + NAME.underPx;
}

/** The names' elements, which each frame places, and the organization a pointer or the keyboard rests on. */
export function useOrganizationNames() {
  const elements = useRef(new Map<string, { element: HTMLButtonElement; width: number }>());
  const [rested, setRested] = useState<string | null>(null);
  const stage = useMemo(
    () => ({
      hold(id: string, element: HTMLButtonElement | null): void {
        if (element) elements.current.set(id, { element, width: element.offsetWidth });
        else elements.current.delete(id);
      },
      rest: setRested,
      place(organizations: readonly OrganizationMark[], extent: number, scale: number): void {
        for (const mark of organizations) {
          const held = elements.current.get(mark.id);
          if (!held) continue;
          const px = (value: number) => `${Math.round(value * 10) / 10}px`;
          const drop = organizationNameDrop(mark, held.width, scale) / scale;
          writeStyle(
            held.element,
            "transform",
            `translate(${px(extent / 2 + mark.x)}, ${px(extent / 2 + mark.y + drop)}) translate(-50%, -50%) scale(calc(1 / var(--crew-fit-scale)))`,
          );
          writeStyle(held.element, "opacity", String(mark.light ?? 1));
        }
      },
    }),
    [],
  );
  return { stage, rested };
}

/**
 * Each organization's icon, or its name while Project labels is on Names: a
 * stop for the keyboard that lights its projects while it is rested on. An
 * icon shows its name under it then.
 */
export function OrganizationNames({
  organizations,
  stage,
  interactive,
  icons,
  labels,
}: {
  organizations: readonly OrganizationMark[];
  stage: ReturnType<typeof useOrganizationNames>["stage"];
  interactive: boolean;
  icons: Readonly<Record<string, string | undefined>> | undefined;
  labels: ProjectLabels | undefined;
}) {
  const named = labels === "names";
  return organizations.map(({ id, name }) => (
    <button
      // The mark's width is read as its element arrives, so whatever may change it makes a new element.
      key={[id, name, named ? "names" : (icons?.[id] ?? "")].join("\n")}
      ref={(element) => stage.hold(id, element)}
      type="button"
      className={named ? "fm-organization-name" : "fm-organization-icon"}
      data-organization={id}
      aria-label={name}
      tabIndex={interactive ? 0 : -1}
      style={{ pointerEvents: interactive ? "auto" : "none" }}
      onPointerEnter={() => stage.rest(id)}
      onPointerLeave={(event) => {
        if (!event.currentTarget.matches(":focus")) stage.rest(null);
      }}
      onFocus={() => stage.rest(id)}
      onBlur={() => stage.rest(null)}
    >
      {named ? (
        name
      ) : (
        <>
          <ProjectIcon
            name={name}
            letters={groupInitials(name)}
            hash={icons?.[id]}
            size={SUN_ICON_PX}
          />
          <span className="fm-organization-icon-name">{name}</span>
        </>
      )}
    </button>
  ));
}
