import { useFrame } from "@react-three/fiber";
import {
    castRay,
    QueryCharacters,
    readDrawnSeconds,
    useTrait,
    useWorld,
    type Entity,
    type World,
} from "@spawnite/engine";
import { Sprite, SpriteShadowCasting } from "@spawnite/engine/2d";
import { useMemo, useRef, useState, use } from "react";
import { Vector3, type Group } from "three";
import { findFloorHeight, floorBodies, floorReach } from "./floorHeight";
import { horseArrivalSeconds, MountTrait } from "./horse.plugin";
import { requireRiderlessSheet } from "./horseSheets";
import { CharacterLightContext } from "../views/characterLight";

//  Red Dead Redemption 2's horse canters up to the rider's whistle from
//  out of sight and rides off when let go (from memory). Here the horse
//  canters in toward the camera from behind the farmer, and back the way
//  it came at a dismount, so it never crosses the farmer on the screen.

/** Metres behind the farmer, away from the camera, the horse canters in
 *  from and back to, where nothing stands in the way. */
const callDistance = 6;

/** The share of the canter the horse takes to grow out of nothing, or to
 *  shrink into it. */
const growShare = 0.25;

/** Whether the horse comes or goes. */
export enum HorseCall {
    Arriving = "arriving",
    Leaving = "leaving",
}

/** A canter of the riderless horse: whether it comes or goes, and the
 *  game seconds it reaches the farmer or vanishes at. */
export interface HorseCanter {
    call: HorseCall;
    endsAtSeconds: number;
}

/** What `useHorseCall` keeps between renders: whether the character rode
 *  at the last one and the arrival it rode by, and the canter under way. */
interface HorseCallMemory {
    wasMounted: boolean;
    arrivesAtSeconds: number;
    canter: HorseCanter | null;
}

/** The share of `canter` run at `seconds` of the game's time, 0 to 1. */
export const readCanterShare = (canter: HorseCanter, seconds: number) =>
    Math.min(
        1,
        Math.max(0, 1 - (canter.endsAtSeconds - seconds) / horseArrivalSeconds),
    );

/** The riderless horse's canter in to `character` or away from it now,
 *  and null otherwise, a character that spawns mounted included. It
 *  arrives as the step's hold on the farmer ends, however late the page
 *  sees the mount, and leaves for `horseArrivalSeconds` of the game's time
 *  after the page sees him get off. Timed by the game's clock, so it
 *  holds while the game stands still. */
export function useHorseCall(character: Entity): HorseCanter | null {
    const world = useWorld();
    const mount = useTrait(character, MountTrait);
    const isMounted = mount?.isMounted ?? false;
    const arrivesAtSeconds = mount?.arrivesAtSeconds ?? 0;
    const [memory, setMemory] = useState<HorseCallMemory>(() => ({
        wasMounted: isMounted,
        arrivesAtSeconds,
        canter: null,
    }));
    const canterRef = useRef(memory.canter);
    canterRef.current = memory.canter;
    useFrame(() => {
        const canter = canterRef.current;
        if (
            !canter ||
            readCanterShare(canter, readDrawnSeconds(world, character)) < 1
        )
            return;
        setMemory((last) =>
            last.canter === canter ? { ...last, canter: null } : last,
        );
    });
    //  Set while rendering rather than in an effect, so the render that
    //  sees the mount already draws the farmer on foot with the horse
    //  coming, never a frame of him in the saddle before it.
    //  A new arrival is a new call, though the page missed the dismount
    //  between them and saw the farmer mounted at both renders.
    if (
        memory.wasMounted === isMounted &&
        (!isMounted || memory.arrivesAtSeconds === arrivesAtSeconds)
    )
        return memory.canter;
    const seconds = readDrawnSeconds(world, character);
    const called = {
        call: isMounted ? HorseCall.Arriving : HorseCall.Leaving,
        endsAtSeconds: isMounted
            ? arrivesAtSeconds
            : seconds + horseArrivalSeconds,
    };
    //  A mount the page first sees after the hold ended rides at once.
    const canter = readCanterShare(called, seconds) < 1 ? called : null;
    setMemory({ wasMounted: isMounted, arrivesAtSeconds, canter });
    return canter;
}

/** What `CalledHorse` takes. */
export interface CalledHorseProps {
    character: Entity;
    canter: HorseCanter;
}

//  Scratch the frame reads into, so a frame makes nothing.
const at = new Vector3();
const from = new Vector3();

/** Metres between the floors the canter's line is read at as it sets off,
 *  and the gap it keeps from what it meets. */
const lineStep = 0.5;

/** Metres above the farmer's feet the line is read at for what stands in
 *  the way: a rail's or a fence's height. */
const lineHeight = 0.5;

/** Metres along `away` from `spot`, up to `callDistance`, the horse can
 *  canter: short of the first thing that stands in the way, such as a
 *  bridge's rail, and of the first step to a floor a stair's rise above
 *  or below the last, such as a deck's edge. */
function measureCanter(world: World, spot: Vector3, away: Vector3) {
    from.copy(spot).setY(spot.y + lineHeight);
    const wall = castRay(world, {
        from,
        direction: away,
        maxDistance: callDistance,
        characters: QueryCharacters.Exclude,
        bodyTypes: floorBodies,
        asEntity: null,
    });
    const most = wall ? wall.distance - lineStep : callDistance;
    let floor = spot.y;
    let reach = 0;
    for (let metres = lineStep; metres <= most; metres += lineStep) {
        at.copy(spot).addScaledVector(away, metres);
        const next = findFloorHeight(world, at, floor);
        if (Math.abs(next - floor) > floorReach.rise) break;
        floor = next;
        reach = metres;
    }
    return reach;
}

/** The riderless horse cantering in to the farmer it sits in, or away
 *  from him, growing from nothing as it sets off and shrinking into it as
 *  it goes. Drawn in the character's view, whose entity its sprite
 *  plays on. */
export function CalledHorse({ character, canter }: CalledHorseProps) {
    const groupRef = useRef<Group>(null);
    const isMeasuredRef = useRef(false);
    //  Where the farmer stood as the canter began, and the line away from
    //  the camera then: the horse comes along it to the spot and leaves
    //  along it, whatever the farmer or the camera does meanwhile.
    const spot = useMemo(() => new Vector3(), []);
    const away = useMemo(() => new Vector3(), []);
    const reachRef = useRef(0);
    const world = useWorld();
    const isArriving = canter.call === HorseCall.Arriving;
    useFrame(({ camera }) => {
        const group = groupRef.current;
        const parent = group?.parent;
        if (!group || !parent) return;
        if (!isMeasuredRef.current) {
            isMeasuredRef.current = true;
            parent.getWorldPosition(spot);
            camera.getWorldDirection(away);
            away.y = 0;
            away.normalize();
            reachRef.current = measureCanter(world, spot, away);
            //  With no room to canter, such as beside a rail, the horse
            //  would grow and shrink inside the farmer: it shows nothing.
            group.visible = reachRef.current > 0;
        }
        const share = readCanterShare(
            canter,
            readDrawnSeconds(world, character),
        );
        //  How far out the horse stands, from 1 at the canter's reach to 0
        //  at the farmer.
        const out = isArriving ? 1 - share : share;
        at.copy(spot).addScaledVector(away, out * reachRef.current);
        at.y = findFloorHeight(world, at, spot.y);
        group.position.copy(parent.worldToLocal(at));
        //  Small far out and whole near the farmer, coming or going.
        group.scale.setScalar(Math.min(1, (1 - out) / growShare));
    });
    return (
        <group ref={groupRef} scale={0}>
            <Sprite
                sheet={requireRiderlessSheet()}
                clip={isArriving ? "walk-down" : "walk-up"}
                upright
                lean={0}
                lit={use(CharacterLightContext)}
                castShadow={SpriteShadowCasting.Proxy}
            />
        </group>
    );
}
