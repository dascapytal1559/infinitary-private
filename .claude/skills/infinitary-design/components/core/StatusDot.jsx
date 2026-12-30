import React from "react";
// One 6px dot per list row in place of a status Badge: the calm way to say
// "signed in" eleven times on one screen. ok = signed in with a
// reading; ring = signed in with no reading yet; warn = a stale
// last-known-good; danger = sign in again; idle = paused; busy = work in
// flight on this row (ember, the working crewmate's heat: a personal panel
// a task is still building); captain = the captain's own hold on this row
// (violet: a task's browser while the captain has control of it). Each tone's
// shape says it with the color gone: disc, ring, hollow or filled diamond.
const disc=(color)=><circle cx="8" cy="8" r="6.6" fill={color}/>;
const hollow=<circle cx="8" cy="8" r="5.3" fill="none" stroke="var(--fg-3)" strokeWidth="2.6"/>;
const shapes={ok:disc("var(--ok)"),busy:disc("var(--hot)"),captain:disc("var(--captain)"),idle:hollow,ring:hollow,
  warn:<path d="M8 1.9 14.1 8 8 14.1 1.9 8z" fill="none" stroke="var(--warn)" strokeWidth="2.6"/>,
  danger:<path d="M8 -.8 16.8 8 8 16.8-.8 8z" fill="var(--danger)"/>};
export function StatusDot({tone="ring",label,style}){
  return <span role="img" aria-label={label} title={label} style={{display:"inline-block",width:6,height:6,flexShrink:0,...style}}><svg viewBox="0 0 16 16" width={6} height={6} aria-hidden="true" style={{display:"block",overflow:"visible"}}>{shapes[tone]||hollow}</svg></span>;
}
