import { TopPlace, TopSlot } from "../hud/topSlots";
import {
    createQuery,
    findCharacter,
    HealthTrait,
    measureLength,
    readGameSeconds,
    readLocalPlayer,
    TransformTrait,
} from "@spawnite/engine/core";
import { Align, Bar, Hud, Stack, Text, useWorldRead } from "@spawnite/engine";
import { playType, PlayType } from "../hud/type";
import { SiegeShadeTrait, SiegeStage, SiegeTrait } from "../night/siege";
import { PineBossTrait, PineEventTrait } from "./eventTrait";
import { BossBarMode, pineBossName, readBossBar } from "./lines";
import { pineBossFloor, readMeterShare } from "./bossRules";
import { pineDarkRadius } from "./rules";

//  The Pine's Warden in the top's boss row for every player in the Pine's
//  fight: its name over the meter of the job in hand, and a line saying
//  what to do. Through a strike's wind-up the bar drains as head hits
//  land, and in the gap between the last waves as any hit lands; it shows
//  no bar while the Warden kneels or stands between its strikes. Its name
//  over a wide bar follows Destiny's and Elden Ring's boss bars (from
//  memory).

const pines = createQuery(PineEventTrait, SiegeTrait, TransformTrait);
const bosses = createQuery(PineBossTrait, HealthTrait);

/** The mode a page reads of the Warden from what every page holds: its
 *  kneel, its blow clock on the tree, the fight's stage and whether its
 *  health stands a meter. */
export function readBossBarMode({
    isKneeling,
    isWindingUp,
    isGap,
    hasMeter,
}: {
    isKneeling: boolean;
    isWindingUp: boolean;
    isGap: boolean;
    hasMeter: boolean;
}) {
    if (isKneeling) return BossBarMode.Kneeling;
    if (hasMeter && isWindingUp) return BossBarMode.Strike;
    if (hasMeter && isGap) return BossBarMode.Kneel;
    return BossBarMode.Standing;
}

/** What the bar shows, read to whole percent, so the HUD repaints only as
 *  it moves; null while no bar shows. A plain record, which
 *  `useWorldRead` compares by value. */
function readShownBar(read: Parameters<Parameters<typeof useWorldRead>[0]>[0]) {
    const player = readLocalPlayer(read);
    const at = player
        ? findCharacter(read, player)?.get(TransformTrait)?.position
        : undefined;
    const siege = read.queryFirst(pines);
    const pine = siege?.get(TransformTrait)?.position;
    const boss = read.queryFirst(bosses);
    const health = boss?.get(HealthTrait);
    const record = boss?.get(PineBossTrait);
    if (!at || !pine || !boss || !health || !record) return null;
    if (siege?.get(PineEventTrait)?.end !== "") return null;
    if (measureLength(at.x - pine.x, at.z - pine.z) > pineDarkRadius)
        return null;
    const blowAt = boss.get(SiegeShadeTrait)?.wardBlowAtSeconds ?? -1;
    const share = readMeterShare(health.current, health.maximum);
    const mode = readBossBarMode({
        isKneeling: record.kneelEndsAtSeconds >= 0,
        isWindingUp: blowAt >= 0 && readGameSeconds(read) < blowAt,
        isGap: siege?.get(SiegeTrait)?.stage === SiegeStage.Gap,
        hasMeter: health.maximum > pineBossFloor,
    });
    return readBossBar({ mode, share });
}

/** The Pine's Warden's bar on the HUD. */
export function PineBossBar() {
    const bar = useWorldRead(readShownBar);
    if (bar === null) return null;
    const { mode, percent, line } = bar;
    return (
        <Hud>
            <TopSlot place={TopPlace.Boss}>
                <Stack
                    align={Align.Center}
                    className="ll-boss"
                    data-mode={mode}
                >
                    <Text
                        className="hud-label"
                        style={playType(PlayType.Number)}
                    >
                        {pineBossName}
                    </Text>
                    {percent !== null && (
                        <Bar
                            label={line}
                            value={percent}
                            maximum={100}
                            color={
                                mode === BossBarMode.Strike
                                    ? "var(--hud-danger)"
                                    : "var(--hud-accent)"
                            }
                            className="ll-boss-track"
                            hitFeedback
                        />
                    )}
                    <Text
                        className="hud-label"
                        style={playType(
                            PlayType.Fine,
                            mode === BossBarMode.Strike
                                ? "var(--hud-danger)"
                                : "var(--hud-ink-muted)",
                        )}
                    >
                        {line}
                    </Text>
                </Stack>
            </TopSlot>
        </Hud>
    );
}
