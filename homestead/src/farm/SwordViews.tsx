import { FloatingText, Views } from "@spawnite/engine";
import effectImpactDust from "../combat/particles/impact-dust.json";
import effectWoodChips from "../combat/particles/wood-chips.json";
import { comboEffects } from "../combat/views/Combo";
import { DamageNumbers } from "../combat/views/DamageNumbers";
import { DashStreak } from "../combat/views/DashStreak";
import { HitEffects } from "../combat/views/HitFeel";
import { MouseGuide } from "../combat/views/MouseGuide";
import { SkillBar } from "../combat/views/SkillBar";
import { SkillWheel } from "../combat/views/SkillWheel";
import { SwordAim, swordFlipbooks } from "../combat/views/Swordplay";
import { worldMarkEffects } from "../combat/views/WorldMarks";
import { combatSwitches } from "./combat";
import { farmEffects } from "./FarmScene";
import { SwordClick } from "./SwordClick";

//  One list, made once: a new list each render would restart the effects.
/** The farm's effects with the sword's dust, chips and embers, and the
 *  leaves and sparks a struck surface throws, for a map where the sword
 *  fights. */
export const swordEffects = [
    ...farmEffects,
    effectImpactDust,
    effectWoodChips,
    ...comboEffects,
    ...worldMarkEffects,
];

/** What `SwordViews` takes. */
interface SwordViewsProps {
    /** Whether a click on a thing to press presses it rather than swinging,
     *  as `SwordClick` says. */
    clickPresses?: boolean;
}

/** What a map with the sword draws: the click or tap that swings it, its
 *  aim and the mouse's guide, its slash, the skill bar and the dash's
 *  trail, and each hit's spark and number. */
export function SwordViews({ clickPresses = false }: SwordViewsProps) {
    return (
        <>
            <Views>
                {combatSwitches.skillWheel ? (
                    <SkillWheel />
                ) : (
                    <SwordClick clickPresses={clickPresses} />
                )}
                {(combatSwitches.skills.length > 0 || combatSwitches.dash) && (
                    <>
                        <SkillBar isWheelShown={combatSwitches.skillWheel} />
                        <DashStreak />
                    </>
                )}
                <SwordAim />
                <MouseGuide />
                <swordFlipbooks.View />
                <HitEffects />
                <DamageNumbers />
            </Views>
            <FloatingText />
        </>
    );
}
