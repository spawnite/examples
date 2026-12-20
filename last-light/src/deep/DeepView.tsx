import type { PropsWithChildren } from "react";
import {
    Align,
    Gap,
    formatHudLength,
    Hud,
    InCanvas,
    Panel,
    readLocalPlayer,
    readRespawnRemainingSeconds,
    Row,
    sendCommand,
    Slot,
    Tap,
    Text,
    useCharacter,
    useTrait,
    useWorld,
    useWorldRead,
    Views,
} from "@spawnite/engine";
import {
    DownedTrait,
    HealthTrait,
    readRespawnPoint,
    readPlayerId,
    readUnixSeconds,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { healthResource, ResourceBar } from "@spawnite/engine/resources";
import { CargoBagTrait, DroppedBagTrait } from "../pvp/cargo";
import { KnockedOutByTrait } from "../pvp/knockout";
import { deep } from "./deep.plugin";
import { isInHealingLight, lightHealPerSecond, readHealGain } from "./healing";
import { readHealInUse } from "./heals";
import { findDownedInReach, readPineStand } from "./knockout";
import { WardDeathTrait } from "./wardDeath";
import { findHeldNight, readSealedAccounts, SiegeTrait } from "../night/siege";
import {
    NightDown,
    readComeBackPlace,
    readDownedScreen,
    readBagMinutesLeft,
    type DownedScreen,
} from "./knockoutRead";
import { StatusLine, StatusTone, vitals, vitalsValue } from "../hud/StatusLine";
import { hudType } from "../hud/type";
import { DeepMusic } from "./DeepMusic";
import { DeepBeds } from "../sound/DeepBeds";
import { DeepLine } from "./DeepLine";
import { KnockoutFrame } from "./KnockoutFrame";
import { KnockoutScreen } from "./KnockoutScreen";

//  The knockout and the healing on the player's page: the health at the
//  bottom left, amber while the light heals it with the heal's line under
//  it, the knocked-out panel with where and when the
//  player stands again, what a rescuer presses, the cargo's bag and the
//  give-up. A phone's buttons show only while
//  they can act. The frame's grey and muffle draw in the canvas,
//  the side's name shows on each crossing of the line, the threat's music
//  plays while a shade hunts the player, and the woods'
//  and the bands' beds play where the player stands.

/** The deep plugin's component, beside the game's own children. */
export function DeepView({ children }: PropsWithChildren) {
    return (
        <>
            {children}
            <Views>
                <DeepHud />
                <DeepLine />
                <DeepMusic />
                <DeepBeds />
            </Views>
            <InCanvas>
                <Views>
                    <KnockoutFrame />
                </Views>
            </InCanvas>
        </>
    );
}

/** What the local player's HUD shows this frame. */
interface Shown {
    /** What the knocked-out screen shows, or null while standing. */
    down: DownedScreen | null;
    /** Whether a touch would revive a downed player in reach. */
    isReviveInReach: boolean;
    /** Whether a claim's light returns the player's health now. */
    isHealing: boolean;
}

const standing: Shown = {
    down: null,
    isReviveInReach: false,
    isHealing: false,
};

/** The share of health under which the bar and its count turn red, as
 *  the damage feedback's low-health pulse starts at 0.3. */
const lowHealthShare = 0.3;

interface HealthVitalProps {
    character: Entity;
    isHealing: boolean;
    isDown: boolean;
}

/** Quarters over the bar, as the group's rows mark theirs and Arc Raiders
 *  segments a squad bar, drawn on the track's own layer over the fill. */
const healthQuarters =
    "relative after:pointer-events-none after:absolute after:inset-0 after:content-[''] after:bg-[repeating-linear-gradient(90deg,transparent_0_calc(25%-1px),rgb(0_0_0/45%)_calc(25%-1px)_25%)]";

/** The order that stands the health at the column's foot, under the
 *  engine's chat, which stands last of a slot's own. */
const atFoot = 1_000_001;

/** The health at the bottom left, as Arc Raiders and Fortnite stand it:
 *  the count in the column's gutter, and a bar about three times as thick
 *  as it was, in quarters, in the HUD's ink, amber while a claim's light
 *  heals it and red below `lowHealthShare`. */
function HealthVital({ character, isHealing, isDown }: HealthVitalProps) {
    const health = useTrait(character, HealthTrait);
    if (!health) return null;
    const isLow = health.current < health.maximum * lowHealthShare;
    const tone = isLow
        ? "var(--hud-danger)"
        : isHealing
          ? "var(--hud-accent)"
          : "var(--hud-ink)";
    return (
        <Panel
            slot={Slot.BottomLeft}
            order={atFoot}
            className="items-start"
            style={{
                margin: `${formatHudLength(4)} 0 0 ${formatHudLength(vitals.inset)}`,
            }}
        >
            <Row
                aria-label={
                    isLow ? "Health low" : isHealing ? "Healing" : "Health"
                }
                align={Align.Center}
                style={{ gap: formatHudLength(vitals.gap) }}
            >
                <Text
                    className={`${vitalsValue} text-right`}
                    style={{
                        //  The count stays in the ink when low, so it holds
                        //  on the low health's red frame, and the bar
                        //  alone turns red, as Fortnite keeps its number
                        //  white.
                        ...hudType(
                            vitals.numberSize,
                            isDown
                                ? "var(--hud-danger)"
                                : isLow
                                  ? "var(--hud-ink)"
                                  : tone,
                        ),
                        lineHeight: 1,
                        minWidth: formatHudLength(vitals.gutter),
                    }}
                >
                    {Math.ceil(health.current)}
                </Text>
                <Row gap={Gap.None} className="relative">
                    <ResourceBar
                        entity={character}
                        resource={healthResource}
                        color={tone}
                        classNames={{
                            track: `rounded-none bg-(--color-health-track) shadow-[0_0_0_1px_rgb(236_230_218/24%)] ${healthQuarters}`,
                            fill: "rounded-none",
                        }}
                        className="h-[calc(var(--hud-unit)*24)] w-[calc(var(--hud-unit)*260)]"
                    />
                    <ComingHealth character={character} />
                </Row>
            </Row>
        </Panel>
    );
}

/** What the heal in use adds, hatched on the bar past the health the
 *  player has: its net gain, as `readHealGain` reads it. */
function ComingHealth({ character }: { character: Entity }) {
    const health = useTrait(character, HealthTrait);
    //  To a tenth, so the hatch redraws as the gain moves and no oftener.
    const coming = useWorldRead(() => {
        const item = readHealInUse(character);
        return item ? Math.round(readHealGain(character, item) * 10) / 10 : 0;
    });
    if (!coming || !health || health.maximum <= 0) return null;
    return (
        <Row
            role="presentation"
            //  Drawn with nothing in it, where an empty Row hides.
            className="ll-coming-health pointer-events-none absolute inset-y-0 empty:flex"
            style={{
                left: `${(health.current / health.maximum) * 100}%`,
                width: `${(coming / health.maximum) * 100}%`,
            }}
        >
            {null}
        </Row>
    );
}

/** Whole minutes left of the cargo bag `character`'s knockout dropped,
 *  or null for none: one the bag's owner emptied is gone. */
function readBagMinutes(world: World, character: Entity): number | null {
    const bag = character.get(DroppedBagTrait)?.bag;
    const record = bag?.isAlive() ? bag.get(CargoBagTrait) : undefined;
    return readBagMinutesLeft(
        record?.expiresAtSeconds ?? null,
        readUnixSeconds(world),
    );
}

/** How a home night holds `account` down, or null for none. */
function readNightDown(world: World, account: string): NightDown | null {
    const siege = findHeldNight(world, account);
    if (!siege) return null;
    if (readSealedAccounts(siege).length > 1) return NightDown.Group;
    return siege.get(SiegeTrait)?.isGetUpSpent
        ? NightDown.Solo
        : NightDown.SoloGetUp;
}

/** The knocked-out screen's parts for the local player's `character`. */
function readDownScreen(world: World, character: Entity) {
    const player = readLocalPlayer(world);
    return readDownedScreen({
        downerName: character.get(KnockedOutByTrait)?.name ?? null,
        seconds: readRespawnRemainingSeconds(character),
        place: readComeBackPlace(
            player ? readRespawnPoint(player) : null,
            readPineStand(world),
        ),
        bagMinutes: readBagMinutes(world, character),
        isQueueCancelled:
            character.get(DroppedBagTrait)?.isQueueCancelled ?? false,
        isFallen: character.has(WardDeathTrait),
        night: player ? readNightDown(world, readPlayerId(player)) : null,
    });
}

function DeepHud() {
    const world = useWorld();
    const character = useCharacter();
    const shown = useWorldRead((read): Shown => {
        if (!character) return standing;
        const isDown = character.has(DownedTrait);
        //  A heal's use keeps the hands, so it offers no revive.
        const downed =
            isDown || readHealInUse(character)
                ? null
                : findDownedInReach(read, character);
        const health = character.get(HealthTrait);
        return {
            down: isDown ? readDownScreen(read, character) : null,
            isReviveInReach: downed !== null,
            isHealing:
                !isDown &&
                !!health &&
                health.current < health.maximum &&
                isInHealingLight(character),
        };
    });
    const isDown = shown.down !== null;
    return (
        <Hud>
            {character && (
                <HealthVital
                    character={character}
                    isHealing={shown.isHealing}
                    isDown={isDown}
                />
            )}
            {isDown && (
                //  The status block's line while down; the PvP zone's tag
                //  stays over it.
                <StatusLine
                    order={0.75}
                    icon="skull"
                    label="Knocked out"
                    tone={StatusTone.Danger}
                />
            )}
            {shown.isHealing && (
                <StatusLine
                    order={0.75}
                    icon="plus"
                    label="Healing"
                    tone={StatusTone.Gain}
                    value={`+${lightHealPerSecond}/s`}
                    spoken={`Healing, +${lightHealPerSecond} a second`}
                />
            )}
            {shown.down && (
                <KnockoutScreen
                    screen={shown.down}
                    onGiveUp={() =>
                        void sendCommand(world, deep.commands.giveUp, {})
                    }
                />
            )}
            {/*  The phone's buttons, each only while it can act. */}
            <Tap input={deep.commands.revive} hidden={!shown.isReviveInReach} />
            <Tap input={deep.commands.giveUp} hidden />
        </Hud>
    );
}
