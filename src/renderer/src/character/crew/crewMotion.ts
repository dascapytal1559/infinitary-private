import { type CrewMotion, DEFAULT_CREW_MOTION } from "@shared/preferences";
import { formationRadius, largeFleet } from "./orbitalPlanes";

/**
 * The crew motion the window's look chose (docs/crew-orbits.md, "Crew
 * motion"), as factors of the app's own look, where 1 changes nothing. One
 * module ref like the stage clock (../stageClock.ts): CrewOrbit sets it from
 * the look, and whatever turns, sizes or stretches an orbit reads it, so every
 * orbit of a kind on the stage follows one choice. Phones draw their own scenes.
 */
export const crewMotion = {
  size: 1,
  /** The first mate's own ring and planes: how fast they turn and how far out they stand. */
  firstMate: { speed: 1, ring: 1 },
  /** The ring the project groups sit on, which rests: how fast the organizations' rings on it turn, and how far it stretches, 0 round and 1 filling the room. */
  projectRing: { speed: 1, stretch: 1 },
  /** Every group's own ring and planes, a computer's or a project's. */
  groups: { speed: 1, ring: 1 },
};

/** Sets the factors from the look's percents. */
export function setCrewMotion(motion: CrewMotion = DEFAULT_CREW_MOTION): void {
  crewMotion.size = motion.size / 100;
  crewMotion.firstMate.speed = motion.firstMateSpeed / 100;
  crewMotion.firstMate.ring = motion.firstMateRingSize / 100;
  crewMotion.projectRing.speed = motion.projectRingSpeed / 100;
  crewMotion.projectRing.stretch = motion.projectRingStretch / 100;
  crewMotion.groups.speed = motion.groupRingSpeed / 100;
  crewMotion.groups.ring = motion.groupRingSize / 100;
}

/**
 * How far a formation of `count` crew reaches from its middle at ring size
 * `ring`, scene px before any group's share: the orbits scale, and the large
 * fleet's galaxy keeps its own size.
 */
export function ringedFormationRadius(count: number, ring: number): number {
  return largeFleet(count) ? formationRadius(count) : formationRadius(count) * ring;
}
