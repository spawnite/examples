import { TopPlace, TopSlot } from "../hud/topSlots";
import {
    createQuery,
    HealthTrait,
    measureLength,
    TransformTrait,
} from "@spawnite/engine/core";
import {
    Align,
    Bar,
    Hud,
    Stack,
    Text,
    useCharacter,
    useWorldRead,
} from "@spawnite/engine";
import { playType, PlayType } from "../hud/type";
import { isGuardianKind, ShadeTrait } from "../night/shades";
import { PineBossTrait } from "../pine/eventTrait";

//  A guardian's name and health in the top's boss row while the
//  player stands near one, as Valheim names Eikthyr and V Rising names a
//  V Blood carrier over a bar (from memory): the HUD's cue that this is a
//  boss, not one more heavy.

/** Metres from a guardian the bar shows within: past its 25 m lamp
 *  notice, so the bar is up before it charges (est.). */
export const guardianBarReach = 40;

const creatures = createQuery(ShadeTrait, HealthTrait, TransformTrait);

/** The nearest living guardian's health share within `guardianBarReach`
 *  of `at`, or null. */
export function findGuardianShare(
    read: Parameters<Parameters<typeof useWorldRead>[0]>[0],
    at: { x: number; z: number },
): number | null {
    let share: number | null = null;
    let nearest = guardianBarReach;
    for (const entity of read.query(creatures)) {
        //  The Pine's boss stands a guardian's rules and has its own bar.
        const kind = entity.get(ShadeTrait)?.kind;
        if (!kind || !isGuardianKind(kind) || entity.has(PineBossTrait))
            continue;
        const health = entity.get(HealthTrait);
        const where = entity.get(TransformTrait)?.position;
        if (!health || !where || health.current <= 0) continue;
        const away = measureLength(where.x - at.x, where.z - at.z);
        if (away > nearest) continue;
        nearest = away;
        share = health.maximum > 0 ? health.current / health.maximum : 0;
    }
    return share;
}

/** The guardian's bar on the HUD. */
export function GuardianBar() {
    const character = useCharacter();
    const share = useWorldRead((read) => {
        const at = character?.get(TransformTrait)?.position;
        if (!at) return null;
        const found = findGuardianShare(read, at);
        //  To a hundredth, so the HUD repaints only as the bar moves.
        return found === null ? null : Math.round(found * 100) / 100;
    });
    if (share === null) return null;
    return (
        <Hud>
            <TopSlot place={TopPlace.Boss}>
                <Stack align={Align.Center} className="ll-boss">
                    <Text className="hud-label" style={playType(PlayType.Body)}>
                        The guardian
                    </Text>
                    <Bar
                        label="The guardian"
                        value={Math.round(share * 100)}
                        maximum={100}
                        color="var(--hud-danger)"
                        className="ll-boss-track"
                    />
                </Stack>
            </TopSlot>
        </Hud>
    );
}
