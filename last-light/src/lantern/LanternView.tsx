import { useFrame } from "@react-three/fiber";
import { GroupTrait } from "../group/group";
import {
    ModelView,
    PointLight,
    useEvent,
    useLoading,
    useTrait,
    useWorld,
    type EntityViewProps,
    type PointLightObject,
} from "@spawnite/engine";
import {
    CaughtUpTrait,
    readRoomSeconds,
    readUnixSeconds,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Group } from "three";
//  The lantern's model, registered with its painted materials.
import "../models";
import { createLanternGlass, setLanternGlow } from "../forest/propMaterials";
import {
    LanternTrait,
    readFuelSecondsAt,
    readLightRadius,
    readLanternLight,
    readLanternLevel,
    readLightStrength,
    readTankSeconds,
    type LanternRecord,
} from "./lantern";
import { isFreshPlanting, readFlameCatch, readPostRise } from "./plantBeat";
import { PaintedFlame, type PaintedFlameProps } from "./PaintedFlame";
import {
    bankArrivalSeconds,
    bankTrailSeconds,
    feedSwellFlame,
    feedSwellSeconds,
    feedSwellLight,
    isFeedJump,
    readBankSwell,
    readFeedSwell,
} from "./feedBeat";
import { LanternRaisedEvent } from "./levels";
import {
    isRiseDue,
    readRiseSwell,
    riseSwellFlame,
    riseSwellGlow,
    riseSwellLight,
    riseSwellSeconds,
} from "./riseBeat";
import { useResultCardShowing } from "../hud/resultCard";
import { isResultWaiting } from "../hud/waitingResults";
import { DeepSound, playDeepSound } from "../deep/sounds";
import { SiegeTrait } from "../night/siege";
import { readRestDim } from "../night/rest";
import { EmberBankedEvent } from "../night/embers";
import { useFrameSieges } from "../night/frameSieges";
import { ClaimBed } from "../sound/DeepBeds";
import { HomeEdge } from "./HomeEdge";
import { PlantSweep, playPlanting } from "./PlantSweep";
import {
    endPlantingBeat,
    sweepEndSeconds,
    type PlantingBeat,
} from "./sweepBeat";

//  A lantern as a page draws it: its post and lamp, and a real light that
//  reaches about two thirds of the level's radius, round the post. Where
//  the light stops, the scene's light mask ends, and the home's members
//  see a faint line on the ground by day (`homeEdgeRead.ts`).
//  A feed swells the flame and its light a moment and plays from the lamp,
//  on every page that draws it. A bank of its night's embers swells it the
//  same way once they reach the lamp, on the room's clock to the fraction
//  of a tick, as the embers' flight runs, so the two agree, a held world's
//  shots included, and the swell grows every frame; the bank plays its
//  own sound.
//  A rise swells the flame, its light and its glass once no result card
//  covers the page, on the same clock, whatever the hour.
//  A lantern the page sees planted rises out of the ground and its flame
//  catches, its light whole from the press.

/** Where the lamp's glass hangs from the post's foot, in metres: at the
 *  arm's end, as `models/lantern_kit.py` builds it, its +x turned to -x
 *  as the engine stands every model. */
export const lampAt = [-0.5, 1.7, 0] as const;
/** The flame's foot, on the fount inside the glass. */
const flameAt: [number, number, number] = [-0.5, 1.6, 0];
/** The flame inside the glass: a painted teardrop half the 0.29 m pane's
 *  height, a lamp's flame and not a bulb, its heart blooming and its
 *  root dark; the lit glass round it carries the pool's source to 5 m. */
const lanternFlame = {
    height: 0.15,
    intensity: 2.6,
    flicker: 0.04,
} as const satisfies Omit<PaintedFlameProps, "position">;
/** The light's warm colour, and its full strength, which `lowLightShare`
 *  dims on low fuel. The night's mask carries the pool on the ground, so
 *  the lamp lights what stands in it, brightest round the post's foot so
 *  the post is the pool's hot centre: a pale coat 2 m from the post reads
 *  tan and unclipped at 16, and timber tan rather than orange. */
const lightColor = "#ffcc96";
const fullIntensity = 16;
/** The light's range over the pool's radius: about two thirds, so its
 *  light stays round the post and lights no ground past the line the
 *  rules draw. A `cue`: it lights the ground characters walk round the
 *  post, so it draws at every quality level, Minimum's empty pool too. */
const lightReach = 0.65;
/** The glass's glow by day, as a share of the night's: a flame burning in
 *  the sun shows in its glass but lights nothing round it. */
const dayGlow = 0.12;

/** Plays `sound` from the lamp of a lantern that stands at `at`. */
const playAtLamp = (
    sound: DeepSound,
    at: { x: number; y: number; z: number },
) =>
    playDeepSound(sound, [
        at.x + lampAt[0],
        at.y + lampAt[1],
        at.z + lampAt[2],
    ]);

/** One bank of a lantern's night's embers: the room's seconds it banked
 *  at and how many. */
interface Bank {
    atSeconds: number;
    count: number;
}
/** Seconds from a bank until its last ember's swell has settled. */
const bankEndSeconds =
    bankArrivalSeconds + 2 * bankTrailSeconds + feedSwellSeconds;

/** One lantern's look, as its prefab draws it. */
export function LanternView({ entity }: EntityViewProps) {
    const world = useWorld();
    const record = useTrait(entity, LanternTrait);
    const group = useTrait(record?.group, GroupTrait);
    const transform = useTrait(entity, TransformTrait);
    const lightRef = useRef<PointLightObject>(null);
    const flameRef = useRef<Group>(null);
    //  The strength last written, so the light is written only when the
    //  fuel changes it and the flame's flicker stands between.
    const written = useRef<number | null>(null);
    const swellRef = useRef<Group>(null);
    //  The fuel left and the level the last frame read, and seconds since
    //  a feed.
    const fed = useRef<{
        fuel: number | null;
        level: number | undefined;
        seconds: number | null;
    }>({ fuel: null, level: undefined, seconds: null });
    //  The room's seconds the lantern last rose at and its moment started
    //  at, null outside the moment.
    const riseRef = useRef<{
        raisedAtSeconds: number;
        startedAtSeconds: number | null;
    } | null>(null);
    useEvent(
        LanternRaisedEvent,
        () => {
            riseRef.current = {
                raisedAtSeconds: readRoomSeconds(world),
                startedAtSeconds: null,
            };
        },
        { entity },
    );
    //  The banks of this lantern's night's embers still swelling it, so
    //  one bank on another never cuts the first short.
    const banksRef = useRef<Bank[]>([]);
    useEvent(EmberBankedEvent, ({ entity: siege, record }) => {
        if (siege?.get(SiegeTrait)?.lantern === entity)
            banksRef.current.push({
                atSeconds: readRoomSeconds(world),
                count: record.count,
            });
    });
    //  The planting's beat from the press to its ring's end, null outside
    //  it: the post, the flame, the ring and the land's burn all read its
    //  seconds, and only this view moves them. A planting spawns the
    //  lantern, and every page holds every lantern from its load, so one
    //  whose view first draws once the page plays, its tank still full when
    //  its group arrives, was just planted.
    const postRef = useRef<Group>(null);
    const plantRef = useRef<PlantingBeat | null>(null);
    //  The beat its ring of embers draws, set as it starts and ends.
    const [planting, setPlanting] = useState<PlantingBeat | null>(null);
    //  The view going ends its planting, so the land draws cleared. A
    //  planting starts after the mount, so an effect replayed at the mount
    //  finds none.
    useEffect(
        () => () => {
            if (plantRef.current) endPlantingBeat(world, plantRef.current);
        },
        [world],
    );
    noteLanternDrawn(world, entity);
    const lamp = useMemo(() => createLanternGlass(), []);
    const sieges = useFrameSieges();
    //  Whether it burns, for its warm bed: read as it first draws, so an
    //  empty lantern never plays one, and set only when it changes.
    const [isLitNow, setLitNow] = useState(() => {
        const read = readLanternLight(world, entity);
        return read?.isLit ?? false;
    });
    useEffect(() => () => lamp.glass.dispose(), [lamp]);

    //  The fuel runs on the clock, so the light reads it every frame.
    useFrame((_, deltaSeconds) => {
        const caught = readPlanting(deltaSeconds);
        const read = readLanternLight(world, entity);
        if (!read || !lightRef.current) return;
        const lantern = entity.get(LanternTrait);
        const group = lantern?.group?.get(GroupTrait);
        const swell = Math.max(
            readSwell(deltaSeconds, read.position, lantern, group?.level),
            readBanksSwell(),
        );
        const rise = riseRef.current ? readRise(read.position) : 0;
        //  None of its light through the high sun, rising through the
        //  golden hour, whole from the dusk, and falling after sunrise. A
        //  lantern burns at every hour, since its fuel and its claim never
        //  pause; the sun outshines it.
        //  At its own foot, so its first bell's dusk lights it as a night.
        const night = sieges.readLampShareAt(read.position.x, read.position.z);
        //  A lost night dims the home while its bell rests, and puts it
        //  out never: its fuel alone does.
        const isLit = read.isLit;
        if (isLit !== isLitNow) setLitNow(isLit);
        const dim = readRestDim(group, readUnixSeconds(world));
        const strength = readLightStrength({ ...read, isLit }) * dim;
        if (flameRef.current) flameRef.current.visible = isLit;
        let light = night * (1 + feedSwellLight * swell);
        let glow = dayGlow + (1 - dayGlow) * night;
        let flame = 1 + feedSwellFlame * swell;
        if (rise > 0) {
            //  The rise swells the light by the share too, so by day it
            //  throws none: the flame and the glass carry the moment.
            light += night * riseSwellLight * rise;
            glow += riseSwellGlow * rise;
            flame = Math.max(flame, 1 + riseSwellFlame * rise);
        }
        glow *= strength;
        const intensity = fullIntensity * strength * light;
        swellRef.current?.scale.setScalar(dim * flame * caught);
        //  The glow told apart from the light, which is none all day.
        const key = intensity + glow * 1e3;
        if (key === written.current) return;
        written.current = key;
        lightRef.current.intensity = intensity;
        setLanternGlow(lamp.glass, glow);
    });

    /** The planting's moment this frame: the post's height over its
     *  foot, written, and the flame's share of its height, handed back. */
    function readPlanting(deltaSeconds: number) {
        let beat = plantRef.current;
        if (takePlanting(world, entity)) {
            const at = entity.get(TransformTrait)?.position;
            //  None with less motion asked for: the lantern stands from the
            //  press, and the land draws cleared.
            beat = plantRef.current = at ? playPlanting(world, at) : null;
            setPlanting(beat);
        } else if (beat) {
            //  The press's own frame stands at the moment's start.
            beat.seconds += Math.min(deltaSeconds, 0.1);
        }
        if (!beat) return 1;
        const { seconds } = beat;
        if (seconds >= sweepEndSeconds) {
            endPlantingBeat(world, beat);
            plantRef.current = null;
            setPlanting(null);
        }
        postRef.current?.position.setY(readPostRise(seconds));
        //  A card of no height draws nothing, as the flame unlit.
        return Math.max(readFlameCatch(seconds), 1e-3);
    }

    /** The feed's swell this frame, 0 to 1: a jump in the tank starts it,
     *  and its sound plays once from the lamp. */
    function readSwell(
        deltaSeconds: number,
        at: { x: number; y: number; z: number },
        record: LanternRecord | undefined,
        level: number | undefined,
    ) {
        const seen = fed.current;
        //  The fuel left, read through the pause, so a night's bell and its
        //  end, and a paused tank's clock jumping ahead, swell nothing.
        const fuel = record
            ? readFuelSecondsAt(record, readUnixSeconds(world))
            : null;
        //  A rise fills the tank too, and its moment is its own.
        if (
            fuel !== null &&
            level === seen.level &&
            isFeedJump(seen.fuel, fuel)
        ) {
            seen.seconds = 0;
            playAtLamp(DeepSound.Fed, at);
        }
        seen.fuel = fuel;
        seen.level = level;
        if (seen.seconds === null) return 0;
        seen.seconds += Math.min(deltaSeconds, 0.1);
        const swell = readFeedSwell(seen.seconds);
        //  Over only once its time has passed, so a still frame does not
        //  end it at its start.
        if (seen.seconds >= feedSwellSeconds) seen.seconds = null;
        return swell;
    }

    /** The rise's swell this frame, 0 to 1: its sound plays once from the
     *  lamp as it starts, and the moment is over once it settles. */
    function readRise(at: { x: number; y: number; z: number }) {
        const rise = riseRef.current;
        if (!rise) return 0;
        const now = readRoomSeconds(world);
        if (rise.startedAtSeconds === null) {
            //  Its own night's card may wait behind another night, and any
            //  night's card covers the world.
            const isResult =
                useResultCardShowing.getState().isShowing ||
                isResultWaiting(world, entity);
            if (!isRiseDue(rise.raisedAtSeconds, now, isResult)) return 0;
            rise.startedAtSeconds = now;
            playAtLamp(DeepSound.Raised, at);
        }
        const seconds = now - rise.startedAtSeconds;
        if (seconds >= riseSwellSeconds) riseRef.current = null;
        return readRiseSwell(seconds);
    }

    /** The banks' swell this frame, the most of any bank's, each stepping
     *  up as its embers land at the lamp, so two banks never stand the
     *  flame past one bank's peak. */
    function readBanksSwell() {
        const now = readRoomSeconds(world);
        const banks = banksRef.current;
        let swell = 0;
        for (let index = banks.length - 1; index >= 0; index--) {
            const { atSeconds, count } = banks[index];
            if (now - atSeconds >= bankEndSeconds) banks.splice(index, 1);
            else swell = Math.max(swell, readBankSwell(now - atSeconds, count));
        }
        return swell;
    }

    if (!record || !transform || !group) return null;
    const radius = readLightRadius(group.level);
    return (
        <group>
            {/*  The post and its flame, which a planting's moment raises;
                 the light stands where the rules put it. */}
            <group ref={postRef} name="lantern-moment">
                <ModelView name="lantern-post" material={lamp.material} />
                <group ref={flameRef}>
                    {/*  At the flame's foot, so a swell grows it from the
                         fount. */}
                    <group ref={swellRef} position={flameAt}>
                        <PaintedFlame
                            position={[0, 0, 0]}
                            {...lanternFlame}
                            light={lightRef}
                        />
                    </group>
                </group>
            </group>
            <PointLight
                ref={lightRef}
                position={lampAt}
                color={lightColor}
                intensity={fullIntensity}
                distance={radius * lightReach}
                decay={1}
                priority={2}
                cue
            />
            {/* Its planting's ring of embers, once. */}
            {planting && <PlantSweep at={transform.position} beat={planting} />}
            {/* The line where its light ends, for its home's members. */}
            <HomeEdge lantern={entity} at={transform.position} />
            {/* Its warm bed within its light, while it burns. */}
            <ClaimBed
                at={transform.position}
                radius={radius}
                isLit={isLitNow}
            />
        </group>
    );
}

//  Whether each lantern a world's page drew may still play its planting's
//  moment: one first drawn once the page plays may, until its group
//  arrives, and each plays it at most once.
type PageWorld = ReturnType<typeof useWorld>;
const plantings = new WeakMap<PageWorld, Map<Entity, boolean>>();

/** Notes `entity`'s first draw on `world`'s page. */
function noteLanternDrawn(world: PageWorld, entity: Entity) {
    let drawn = plantings.get(world);
    if (!drawn) plantings.set(world, (drawn = new Map()));
    //  Never one a replica caught up on, as a welcome or a resync brings
    //  every lantern standing.
    if (!drawn.has(entity))
        drawn.set(
            entity,
            useLoading.getState().ready && !entity.has(CaughtUpTrait),
        );
}

/** Whether `entity`'s planting starts now: drawn first once the page
 *  played, its group arrived, a player planted it and its tank is still
 *  full. Settled once the group arrives, and none for a fixture a scene
 *  placed. */
function takePlanting(world: PageWorld, entity: Entity) {
    const drawn = plantings.get(world);
    if (!drawn?.get(entity)) return false;
    const lantern = entity.get(LanternTrait);
    const level = lantern && readLanternLevel(lantern);
    if (!lantern || !level) return false;
    drawn.set(entity, false);
    return (
        lantern.planter !== "" &&
        isFreshPlanting(
            readFuelSecondsAt(lantern, readUnixSeconds(world)),
            readTankSeconds(level),
            lantern.pausedAtSeconds >= 0,
        )
    );
}
