import { MathUtils } from "three";
import { Technique } from "./plan";

/** What a skill from 0 to 1 makes of a bot's touch. */
export interface BotSkill {
    /** Seconds after a launch before the bot starts for the ball. */
    reactionSeconds: number;
    /** The most it stands off its line, metres. */
    standError: number;
    /** The most it misreads its own place by as it times its touch, metres:
     *  a tenth of a metre turns a launch by 2 or 3 m/s. */
    touchError: number;
    /** Whether it returns the first touch over the net, as a beginner. */
    isOverFirst: boolean;
    /** The ways it meets a ball sent over the net, and a pass. */
    attacks: readonly Technique[];
    passes: readonly Technique[];
    /** The least seconds its return stays up: the time it leaves the other
     *  side. */
    leastSeconds: number;
    /** What an attack aims at. */
    target: AttackTarget;
    /** The share of second touches it sets with the set button for a
     *  teammate placed to hit, where the set is ready: rare for a beginner,
     *  most often for the best, and never every time. */
    setShare: number;
}

/** Where an attack aims. */
export enum AttackTarget {
    /** The middle of the far half. */
    Middle = "middle",
    /** The deeper half, anywhere across. */
    Deep = "deep",
    /** The far half's widest gap between the defenders. */
    Gap = "gap",
}

/** The skill table at `skill`: reaction and error eased between the
 *  table's three rows, the techniques and aims stepped. */
export function readBotSkill(skill: number): BotSkill {
    const s = MathUtils.clamp(skill, 0, 1);
    const ease = (low: number, mid: number, high: number) =>
        s < 0.5
            ? MathUtils.lerp(low, mid, s / 0.5)
            : MathUtils.lerp(mid, high, (s - 0.5) / 0.5);
    const { Still, Drive, Jump, Flip } = Technique;
    const attacks = s >= 0.25 ? [Still, Drive, Jump, Flip] : [Still];
    if (s >= 0.8) attacks.push(Technique.LiftRoll);
    return {
        reactionSeconds: ease(0.6, 0.35, 0.15),
        standError: ease(1.6, 0.6, 0.2),
        touchError: ease(0.4, 0.12, 0.01),
        isOverFirst: s < 0.25,
        attacks,
        passes: s >= 0.25 ? [Still, Drive, Jump] : [Still],
        leastSeconds: ease(2.6, 2.2, 1.2),
        target:
            s < 0.25
                ? AttackTarget.Middle
                : s < 0.75
                  ? AttackTarget.Deep
                  : AttackTarget.Gap,
        setShare: ease(0.1, 0.35, 0.6),
    };
}
