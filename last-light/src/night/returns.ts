import {
    DownedTrait,
    findCharacter,
    HealthTrait,
    isCharacterClearAt,
    measureLength,
    readField,
    readPlayerId,
    readPlayers,
    readTickIndex,
    setTrait,
    teleport,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type GroundPosition,
    type World,
} from "@spawnite/engine/core";
import { findArena, isClearLanding } from "./arena";
import { arenaRiseClear, wallMargin } from "./table";
import { readGroundHeight } from "./ground";
import {
    pickLanding,
    pickWholeLanding,
    type LandingRegion,
    type LandingPoint,
} from "./landing";
import { NightRecordTrait } from "./record";
import { readSealedAccounts, SiegeStage, SiegeTrait } from "./siege";
import { isPlacedForNight, notePlaced } from "./placed";

//  A listed player whose character the room removed and made again comes
//  back at the lantern, down while a wave runs. Where they land is the
//  arena's own search, from the post out over the whole circle, so a
//  blocked post only costs the few seconds its lattice takes to come round.

/** Metres from the post a character stood there tries first. */
const nearMetres = [2, 4] as const;
/** Metres from any other player's character one is stood. */
const apart = 1;

/** Where a character may be stood round a post at `x`, `z` inside a wall
 *  `wall` metres out, clear of its line while it rises. */
export function readPostRegion(
    { x, z, wall }: { x: number; z: number; wall: number },
    isRising: boolean,
): LandingRegion {
    const limit = wall - (isRising ? arenaRiseClear : wallMargin);
    return {
        anyOf: [{ x, z, radius: limit }],
        allOf: [],
        bands: [],
        clear: arenaRiseClear,
        edges: nearMetres.map((radius) => ({ x, z, radius })),
        areas: [{ x, z, from: 0, to: limit }],
    };
}

/** Whether a character that returns while its night stands at `stage` lies
 *  down: while a wave runs, until it ends or a teammate revives them. */
export const isReturnedDown = (stage: SiegeStage) => stage === SiegeStage.Wave;

const points: LandingPoint[] = [];
//  Where the other players' characters are, and the point tested, each
//  written in place.
const others: { x: number; z: number }[] = [];
const otherPool: typeof others = [];
const feet = { x: 0, y: 0, z: 0 };

/** Reads into `others` where every player's character but `character`
 *  stands or lies. */
function readOthers(world: World, character: Entity) {
    others.length = 0;
    for (const player of readPlayers(world)) {
        const other = findCharacter(world, player);
        const at = other?.get(TransformTrait)?.position;
        if (at && other !== character) {
            const point = (otherPool[others.length] ??= { x: 0, z: 0 });
            point.x = at.x;
            point.z = at.z;
            others.push(point);
        }
    }
}

/** Whether `character` may be stood at `x`, `z`: dry ground with nothing
 *  solid over a step's height, its own capsule clear, and no other
 *  player's character within `apart`. */
function isStandClear(
    step: AuthoritativeStep,
    character: Entity,
    x: number,
    z: number,
) {
    if (others.some((each) => measureLength(x - each.x, z - each.z) < apart))
        return false;
    if (!isClearLanding(step, character, x, z)) return false;
    feet.x = x;
    feet.y = readGroundHeight(step.world, x, z);
    feet.z = z;
    return isCharacterClearAt(step.world, character, feet);
}

/** The post a character is stood round, and its night's wall. */
interface Post {
    x: number;
    z: number;
    wall: number;
    isRising: boolean;
}

/** Stands `character` on the clear dry ground of `post`'s circle nearest
 *  `from`, the post where left out, as this tick's search finds it. Whether
 *  it found any; where not, it moves nothing. */
export function standAtPost(
    step: AuthoritativeStep,
    character: Entity,
    { from, ...post }: Post & { from?: { x: number; z: number } },
) {
    return standInRegion(step, character, {
        region: readPostRegion(post, post.isRising),
        from: from ?? post,
    });
}

/** Where `standInRegion` stands a character: the region, the point it
 *  lands nearest, and whether one call tries every slice of the region's
 *  lattice rather than this tick's, as `pickWholeLanding` does. */
export interface RegionStand {
    region: LandingRegion;
    from: Readonly<GroundPosition>;
    isWhole?: boolean;
}

/** Stands `character` on the first clear dry ground of `region` that the
 *  search from `from` finds, this tick's slice or the whole lattice where
 *  `isWhole`, clear of every other player's character. Whether it landed clear; where
 *  it found no point, it moves nothing. */
export function standInRegion(
    step: AuthoritativeStep,
    character: Entity,
    { region, from, isWhole = false }: RegionStand,
) {
    readOthers(step.world, character);
    const point = (isWhole ? pickWholeLanding : pickLanding)(
        region,
        from.x,
        from.z,
        readTickIndex(step.tick),
        (x, z) => isStandClear(step, character, x, z),
        points,
    );
    if (!point) return false;
    return teleport(step, character, {
        position: {
            x: point.x,
            y: readGroundHeight(step.world, point.x, point.z),
            z: point.z,
        },
        keepVelocity: false,
    }).isClear;
}

interface ReturnNight {
    siege: Entity;
    id: string;
    stage: SiegeStage;
    accounts: readonly string[];
}

const nightPool: ReturnNight[] = [];
const activeNights: ReturnNight[] = [];
const listedNights: ReturnNight[] = [];

/** The home nights from the bell to the end, each with its list. */
function listNights(world: World) {
    let count = 0;
    for (const siege of world.query(NightRecordTrait, SiegeTrait)) {
        const stage = readField(siege, SiegeTrait, "stage");
        const id = readField(siege, NightRecordTrait, "id");
        if (
            id &&
            (stage === SiegeStage.Ready ||
                stage === SiegeStage.Wave ||
                stage === SiegeStage.Gap)
        ) {
            const accounts = readSealedAccounts(siege);
            const night = (nightPool[count] ??= { siege, id, stage, accounts });
            night.siege = siege;
            night.id = id;
            night.stage = stage;
            night.accounts = accounts;
            activeNights[count++] = night;
        }
    }
    activeNights.length = count;
    return activeNights;
}

/** Stands each listed player's character that its night's bell never stood
 *  at the lantern: one the room made again, or one that was away. A
 *  character the room held through a short drop is the same one, and stays
 *  where it stood. Where no ground is clear yet the character stays, and
 *  the next step's search tries on. */
export function returnListed(step: AuthoritativeStep) {
    const nights = listNights(step.world);
    if (nights.length === 0) return;
    for (const player of readPlayers(step.world)) {
        const account = readPlayerId(player);
        const character = findCharacter(step.world, player);
        if (!character) continue;
        //  A player on two nights' lists is stood once, at the older one.
        listedNights.length = 0;
        let isPlaced = false;
        for (const night of nights) {
            if (!night.accounts.includes(account)) continue;
            if (isPlacedForNight(character, night.id)) {
                isPlaced = true;
                break;
            }
            listedNights.push(night);
        }
        const owed = listedNights[0];
        if (!owed || isPlaced) continue;
        const arena = findArena(step, owed.siege);
        if (!arena || !standAtPost(step, character, arena)) continue;
        for (const { id } of listedNights) notePlaced(step, character, id);
        const health = character.get(HealthTrait);
        if (
            isReturnedDown(owed.stage) &&
            health &&
            !character.has(DownedTrait) &&
            health.current > 0
        )
            setTrait(step, character, HealthTrait, { ...health, current: 0 });
    }
}
