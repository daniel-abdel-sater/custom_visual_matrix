// Priority: per-cell field \u2192 severity preset \u2192 General default animation \u2192 none.

import { Cell, AnimName } from "../types";

export interface SeverityPreset { color: string; anim: AnimName; speed: number; randomness: number; }

export interface AnimationInputs {
  cell: Cell;
  severityPreset?: SeverityPreset;
  defaultAnim: AnimName | "shimmer";   // from General card
  defaultSpeed: number;                // 0..100 (used for non-shimmer default)
  shimmerIntensity: number;            // 0..100 (used only when defaultAnim === "shimmer")
  shimmerBudget: number;               // remaining cells allowed to animate
  randomness: number;                  // 0..100 \u2014 per-cell negative delay spread within duration
  rndDelay: number;
}

function delayForRandomness(durationCss: string, randomness: number, rnd01: number): string {
  if(!randomness || randomness <= 0) return "0s";
  // parse "Nms" / "Ns" into ms
  const m = /^([\d.]+)(ms|s)$/.exec(durationCss);
  if(!m) return "0s";
  const durMs = m[2] === "s" ? parseFloat(m[1]) * 1000 : parseFloat(m[1]);
  const spread = durMs * (randomness / 100);
  return `-${Math.round(rnd01 * spread)}ms`;
}

export interface AnimationPlan {
  cssClass: string | null;
  inlineAnimation: string | null;
  background?: string;
}

function speedToDuration(speed: number): string {
  const s = Math.max(0, Math.min(100, speed));
  if(s === 0) return "0s";
  const ms = Math.round(3000 - ((Math.max(1, s) - 1) * 2700) / 99);
  return `${ms}ms`;
}

export function planAnimation(i: AnimationInputs): AnimationPlan {
  const c = i.cell;

  // 1) Per-cell override (HIGHEST)
  if(c.animStyle && c.animStyle !== "none"){
    const speed = (c.animSpeed != null && c.animSpeed > 0) ? c.animSpeed : i.defaultSpeed;
    const dur = speedToDuration(speed);
    const delay = delayForRandomness(dur, i.randomness, i.rndDelay);
    return {
      cssClass: `anim-${c.animStyle}`,
      inlineAnimation: `anim-${c.animStyle} ${dur} ${delay} ease-in-out infinite`
    };
  }

  // 2) Severity preset \u2014 isolated from General (uses its own randomness).
  //    Per-cell animSpeed field, when SET (> 0), overrides severity preset's speed.
  //    Per-cell animStyle is already handled above as case 1; by this point it's
  //    either "none" or unset, so severity anim wins.
  if(c.severity && i.severityPreset){
    const p = i.severityPreset;
    const effectiveSpeed = (c.animSpeed != null && c.animSpeed > 0) ? c.animSpeed : p.speed;
    if(p.anim && p.anim !== "none"){
      const dur = speedToDuration(effectiveSpeed);
      const delay = delayForRandomness(dur, p.randomness, i.rndDelay);
      return {
        cssClass: `anim-${p.anim}`,
        inlineAnimation: `anim-${p.anim} ${dur} ${delay} ease-in-out infinite`,
        background: p.color
      };
    }
    // Color-only severity (anim = none). Background empty string \u2192 falls through
    // to per-measure FX / scale color in gridManager's `plan.background || baseBg`.
    return { cssClass: null, inlineAnimation: null, background: p.color };
  }

  // 3) General default animation (budget-capped)
  if(i.defaultAnim && i.defaultAnim !== "none" && i.shimmerBudget > 0){
    if(i.defaultAnim === "shimmer"){
      if(i.shimmerIntensity > 0){
        const dur = (1800 - i.shimmerIntensity*8) + i.rndDelay*1400;
        // Shimmer randomness uses the same control: scales the global delay spread.
        const rFactor = Math.max(0, Math.min(100, i.randomness)) / 100;
        const delay = i.rndDelay * 2500 * (rFactor > 0 ? rFactor : 1);
        return {
          cssClass: "anim-shimmer",
          inlineAnimation: `cellShimmer ${dur|0}ms ${delay|0}ms ease-in-out infinite`
        };
      }
    } else {
      const dur = speedToDuration(i.defaultSpeed);
      const delay = delayForRandomness(dur, i.randomness, i.rndDelay);
      return {
        cssClass: `anim-${i.defaultAnim}`,
        inlineAnimation: `anim-${i.defaultAnim} ${dur} ${delay} ease-in-out infinite`
      };
    }
  }

  return { cssClass: null, inlineAnimation: null };
}
