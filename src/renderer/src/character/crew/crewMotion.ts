import { type CrewMotion, DEFAULT_CREW_MOTION } from "@shared/preferences";

/**
 * The crew motion the window's look chose (docs/crew-orbits.md, "Crew
 * motion"), as factors of the app's own look, where 1 changes nothing. One
 * module ref like the stage clock (../stageClock.ts): CrewOrbit sets it from
 * the look, and whatever turns or leans an orbit reads it, so every orbit
 * on the stage follows one choice. Phones draw their own scenes.
 */
export const crewMotion = { size: 1, speed: 1, tilt: 1 };

/** Sets the factors from the look's percents. */
export function setCrewMotion(motion: CrewMotion = DEFAULT_CREW_MOTION): void {
  crewMotion.size = motion.size / 100;
  crewMotion.speed = motion.speed / 100;
  crewMotion.tilt = motion.tilt / 100;
}

/** The most a tilt leans an orbit, radians: short of edge-on, where a ring would draw as a line. */
const MOST_LEAN = (80 * Math.PI) / 180;

/** An orbit's lean from face-on, radians, at the chosen tilt; `rad` is the app's own. */
export function lean(rad: number): number {
  return crewMotion.tilt === 1 ? rad : Math.min(MOST_LEAN, rad * crewMotion.tilt);
}

/** `lean` in degrees, for the planes that keep theirs in degrees. */
export function leanDeg(deg: number): number {
  return crewMotion.tilt === 1 ? deg : (lean((deg * Math.PI) / 180) * 180) / Math.PI;
}

/**
 * The ring's minor/major ratio (orbit.ts `OrbitTuning.tilt`, the cosine of
 * its lean) at the chosen tilt.
 */
export function ringSquash(ratio: number): number {
  return crewMotion.tilt === 1 ? ratio : Math.cos(lean(Math.acos(ratio)));
}
