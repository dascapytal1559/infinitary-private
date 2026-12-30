import type { ProjectLabels } from "@shared/preferences";
import { groupInitials } from "@shared/projectIcon";
import { useMemo, useRef, useState } from "react";
import { ProjectIcon } from "../../app/ProjectIcon";
import type { CrewColors } from "./crewmate";
import { writeStyle } from "./domWrites";
import { CROWDED_PLANES } from "./orbitalPlanes";
import type { OrganizationMark } from "./orbitFrame";
import { RING_REACH } from "./projectSeats";
import { SUN_ICON_PX } from "./projectSuns";
import { paintRingLine } from "./ringLine";

/**
 * The mark round a project group's projects (docs/crew-orbits.md,
 * "Project groups"): the tilted ring their crews' centers travel, a wash of
 * light behind them on the same plane, and the group's icon or its name.
 */

/** The wash's reach past the crews, and its strength at the middle. */
export const ORGANIZATION_WASH = { pastPx: 20, alpha: 0.09 } as const;
/** Screen px: clear air each side of a name or icon inside the ring, half its height, and how far under the crews one that does not fit stands. */
const NAME = { clearPx: 14, halfPx: 15, underPx: 36 } as const;

const { node: LEAN, inclination } = CROWDED_PLANES[0];
/** How flat the tilt draws a circle. */
const FLAT = Math.cos((inclination * Math.PI) / 180);

/** The washes and rings, on the far canvas under the suns, in the order given: the farthest group's first. */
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
    const radius = reach + ORGANIZATION_WASH.pastPx;
    const wash = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
    wash.addColorStop(0, `rgba(${accent},${ORGANIZATION_WASH.alpha * light})`);
    wash.addColorStop(1, `rgba(${accent},0)`);
    ctx.save();
    ctx.translate(cx + x, cy + y);
    ctx.rotate(LEAN);
    ctx.scale(1, FLAT);
    ctx.fillStyle = wash;
    ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
    ctx.restore();
    paintRingLine(ctx, { x: cx + x, y: cy + y, across: ring, down: ring }, scale, colors, light);
  }
}

/**
 * How far under its ring's middle a name or icon `width` px wide stands,
 * screen px: nothing while its corners, with their clear air, lie inside the
 * tilted ring.
 */
export function organizationNameDrop(
  { ring, below }: Pick<OrganizationMark, "ring" | "below">,
  width: number,
  scale: number,
): number {
  const x = width / 2 + NAME.clearPx;
  const corner = Math.max(
    ...[NAME.halfPx, -NAME.halfPx].map((y) =>
      Math.hypot(
        x * Math.cos(LEAN) + y * Math.sin(LEAN),
        (y * Math.cos(LEAN) - x * Math.sin(LEAN)) / FLAT,
      ),
    ),
  );
  return ring * scale >= corner ? 0 : below * scale + NAME.underPx;
}

/**
 * Where a name or icon stands from its ring's middle, screen px: in the middle
 * while it fits, else under the crews, or in a wing beside them (`beside`).
 */
export function organizationNameOffset(
  mark: Pick<OrganizationMark, "ring" | "reach" | "below" | "beside">,
  width: number,
  scale: number,
): { x: number; y: number } {
  const drop = organizationNameDrop(mark, width, scale);
  if (drop === 0 || !mark.beside) return { x: 0, y: drop };
  return { x: mark.beside * (mark.reach * RING_REACH.x * scale + width / 2 + NAME.clearPx), y: 0 };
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
          const off = organizationNameOffset(mark, held.width, scale);
          writeStyle(
            held.element,
            "transform",
            `translate(${px(extent / 2 + mark.x + off.x / scale)}, ${px(extent / 2 + mark.y + off.y / scale)}) translate(-50%, -50%) scale(calc(1 / var(--crew-fit-scale)))`,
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
 * Each organization's letters, or its name while Project labels is on Names: a
 * stop for the keyboard that lights its projects while it is rested on. The
 * letters show its name under them then.
 */
export function OrganizationNames({
  organizations,
  stage,
  interactive,
  labels,
}: {
  organizations: readonly OrganizationMark[];
  stage: ReturnType<typeof useOrganizationNames>["stage"];
  interactive: boolean;
  labels: ProjectLabels | undefined;
}) {
  const named = labels === "names";
  return organizations.map(({ id, name }) => (
    <button
      // The mark's width is read as its element arrives, so whatever may change it makes a new element.
      key={[id, name, named ? "names" : ""].join("\n")}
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
            hash={undefined}
            size={SUN_ICON_PX}
          />
          <span className="fm-organization-icon-name">{name}</span>
        </>
      )}
    </button>
  ));
}
