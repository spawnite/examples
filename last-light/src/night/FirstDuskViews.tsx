import { useFrame } from "@react-three/fiber";
import {
    lazy,
    Suspense,
    useCallback,
    useEffect,
    useRef,
    useState,
} from "react";
import { DoubleSide, FrontSide, type Group, MathUtils } from "three";
import {
    useLoadingHold,
    useQuery,
    useTrait,
    useWorld,
    type Entity,
} from "@spawnite/engine";
import { measureLength, readGameSeconds } from "@spawnite/engine/core";
import type {
    ColumnBody as ColumnBodyType,
    ColumnGlow,
    Foot,
    WarmColumnLooks as WarmColumnLooksType,
} from "./ColumnBody";
import { readArrival, readDeparture, readWallClock } from "./arrival";
import { readDrawnClockSeconds, type ClockSeconds } from "./clockSeconds";
import { columnShape } from "./columnShape";
import {
    firstDuskReach,
    readNightRim,
    readHomeColumn,
    type FirstDusk,
} from "./firstDusk";
import { PineEventTrait } from "../pine/eventTrait";
import { pineDarkRadius } from "../pine/rules";
import { useFrameSieges } from "./frameSieges";
import {
    isFirstDusk,
    readWaveOpensAt,
    SiegeStage,
    SiegeTrait,
    type SiegeRecord,
} from "./siege";
import { laneGlowLeadSeconds } from "./table";
import { readLaneBearing } from "./stream";

//  What every page draws of a first bell's dusk: a column of dark smoke
//  standing over the claim, which neighbours see from afar and walk into
//  to help. It is concealment, since it hides what stands inside it from a
//  player outside, so it draws the same at every quality level and backend,
//  and nothing in it scales. Its wall and cap are one closed opaque surface
//  from under the ground to its top, so the depth test hides everything
//  inside it, a translucent shade's body too, which a transparent wall
//  sorted by its centre would let through; `columnLook` holds its shape and
//  its materials. One inside sees its dark wall round them and the sky
//  through its top. It draws back with the dark over its dawn, or within a
//  few seconds of its night ending, and goes.

/** Metres a column's foot moves before its ground is read again. */
const footMoved = 0.25;

/** Metres the column stands under the ground before it rises and after
 *  it falls: its height over the highest ground under its rim, so its
 *  head reaches that ground. It rises out of the ground at the bell and
 *  sinks back into it as its night departs, by the beats in `arrival.ts`. */
const sinkDepth = columnShape.lidHeight + columnShape.capHeight;

/** Metres the head stands over the ground where its puffs start to show,
 *  and where they show whole: over a player's head, so none rolls round
 *  the camera as the head passes it. */
const puffsFrom = 20;
const puffsWhole = 60;

/** Seconds a lane's glow rises over, whole `laneGlowLeadSeconds` before its
 *  wave opens. */
export const laneWarnSeconds = 3;

/** Seconds a lane's glow takes to die once its wave has opened. */
const laneFadeSeconds = 1.5;

/** The clocks a column's frame reads, where the page draws: written for
 *  each read and read at once. */
const drawn: ClockSeconds = { game: 0, unix: 0 };

/** The lanes' glow of `record` at the clock of `world`, or at `now` in
 *  game seconds where a page draws: rising over the `laneWarnSeconds` to
 *  `laneGlowLeadSeconds` before a wave, from the bearing each lane comes
 *  down, holding until the wave opens, and dying once it does. Writes the
 *  bearings into `glow`, and returns the glow before the fade, 0 to 1,
 *  or -1 while a wave runs. */
export function readLaneGlow(
    world: Parameters<typeof readGameSeconds>[0],
    record: SiegeRecord,
    glow: ColumnGlow,
    now = readGameSeconds(world),
) {
    if (record.stage !== SiegeStage.Ready && record.stage !== SiegeStage.Gap)
        return -1;
    //  Seconds to the glow whole, `laneGlowLeadSeconds` before the wave
    //  opens.
    const left = readWaveOpensAt(world, record) - laneGlowLeadSeconds - now;
    if (left > laneWarnSeconds) return 0;
    glow.lanes.fill(0);
    for (let lane = 0; lane < Math.min(Math.max(record.lanes, 1), 4); lane++) {
        const bearing = readLaneBearing(record, lane);
        glow.lanes[lane * 2] = Math.cos(bearing);
        glow.lanes[lane * 2 + 1] = Math.sin(bearing);
    }
    const share = 1 - Math.max(left, 0) / laneWarnSeconds;
    return share * share;
}

/** The column's renderer code, out of the first load and fetched as the
 *  night's views mount, the page's load holding till it lands. A load
 *  that fails throws `ColumnLoadError`. */
const loadColumnBody = async () => {
    try {
        const loaded = await import("./ColumnBody");
        landedBody = loaded.ColumnBody;
        landedWarm = loaded.WarmColumnLooks;
        return loaded;
    } catch (error) {
        throw new ColumnLoadError(error);
    }
};

/** The column's code did not load, so this page cannot draw the column
 *  every other page draws, and it stops on the game's failure screen,
 *  whose button reloads the page: a browser keeps a failed import's
 *  answer for the page's life, so only a reload tries it again. */
export class ColumnLoadError extends Error {
    constructor(cause: unknown) {
        super(
            "The first bell's column of dark could not load its code, so this page cannot draw it as every other page does. Reload the page to try again.",
            { cause },
        );
        this.name = "ColumnLoadError";
    }
}
/** The column's body once its code has landed, drawn as it is rather
 *  than through the lazy one, which suspends once even when its code has
 *  landed, so a bell rung after the load holds nothing. */
let landedBody: typeof ColumnBodyType | undefined;
/** The hidden copies of the column's materials, once its code has landed. */
let landedWarm: typeof WarmColumnLooksType | undefined;
const ColumnBody = lazy(async () => ({
    default: (await loadColumnBody()).ColumnBody,
}));

/** One first bell's column, or the Pine's event's, standing at its
 *  siege at `fullRadius`: a home's, round its light's `rim`, sinks into
 *  the ground at that radius as its night ends, and the Pine's, with no
 *  rim, draws back to nothing. */
function FirstDuskColumn({
    entity,
    duskAtSeconds,
    fullRadius,
    rim,
    isWorldNight = false,
}: {
    entity: Entity;
    duskAtSeconds: number;
    fullRadius: number;
    rim?: number;
    /** A home night on the world's night, which the rules' dark leaves
     *  out: read by `readHomeColumn`. */
    isWorldNight?: boolean;
}) {
    const world = useWorld();
    const sieges = useFrameSieges();
    const groupRef = useRef<Group>(null);
    //  Seconds since its dusk, from the room's clock, which every page
    //  reads alike, to the fraction of a tick: a home's column churns
    //  faster as it rises.
    const isHome = rim !== undefined;
    const readSeconds = useCallback(() => {
        const seconds =
            readDrawnClockSeconds(world, drawn).unix - duskAtSeconds;
        return isHome ? readWallClock(seconds) : seconds;
    }, [world, duskAtSeconds, isHome]);
    const glow = useRef<ColumnGlow>({
        climb: 0,
        sunk: 0,
        puffs: 1,
        lane: 0,
        lanes: [0, 0, 0, 0, 0, 0, 0, 0],
        seam: 1,
    });
    //  The foot the column's ground was read round, once it stands.
    const [foot, setFoot] = useState<Foot>();
    const homeColumn = useRef<FirstDusk>(undefined);
    //  The lanes' glow as it last stood before a wave, and when.
    const laneStood = useRef({ glow: 0, at: 0 });
    useFrame(() => {
        const group = groupRef.current;
        if (!group) return;
        //  Every beat below on the page's drawn clock, as the shared read
        //  of the first bells' columns is, so the wall moves every frame.
        const now = readDrawnClockSeconds(world, drawn);
        const column = isWorldNight
            ? (homeColumn.current = readHomeColumn(
                  world,
                  entity,
                  homeColumn.current,
                  now,
              ))
            : sieges.readFirstDusks().find(({ siege }) => siege === entity);
        group.visible = column !== undefined;
        if (!column) return;
        //  At its lantern's foot, read here: the lanes' markers already
        //  place the siege's entity, and an entity takes one placement.
        //  A home's column rises out of the ground from its bell, and
        //  sinks back into it at once as its night ends.
        let sunk = 0;
        let radius = column.radius;
        if (rim !== undefined) {
            const reach = (column.radius - rim) / (fullRadius - rim);
            //  The wall stands at its full rim while it sinks, and never
            //  draws in.
            radius = fullRadius;
            const record = entity.get(SiegeTrait);
            const arriving = readArrival(column.arrivalSeconds);
            //  The height it reached, drawn down by its departure.
            const leaving = readDeparture(1 - reach);
            sunk = 1 - arriving.wall * leaving.wall;
            const lane = record
                ? readLaneGlow(world, record, glow.current, now.game)
                : -1;
            const held = glow.current;
            held.climb = arriving.surge * leaving.wall;
            held.seam = leaving.seam;
            held.sunk = sunk * sinkDepth;
            held.puffs =
                arriving.puffs *
                MathUtils.smoothstep(
                    (1 - sunk) * sinkDepth,
                    puffsFrom,
                    puffsWhole,
                );
            //  The glow fades from where it stood as the wave opens, on the
            //  room's clock, so every page fades it alike.
            const stood = laneStood.current;
            if (lane >= 0) {
                stood.glow = lane;
                stood.at = now.game;
            }
            held.lane =
                lane >= 0
                    ? lane
                    : Math.max(
                          stood.glow *
                              (1 - (now.game - stood.at) / laneFadeSeconds),
                          0,
                      );
        }
        //  Wholly under the ground, it draws nothing.
        if (sunk >= 1) group.visible = false;
        group.position.set(column.x, column.y - sunk * sinkDepth, column.z);
        const share = radius / fullRadius;
        group.scale.set(share, 1, share);
        if (
            !foot ||
            measureLength(foot.x - column.x, foot.z - column.z) > footMoved ||
            Math.abs(foot.y - column.y) > footMoved
        )
            setFoot({ x: column.x, y: column.y, z: column.z });
    });
    //  The landed body draws at once; the lazy one suspends till it lands.
    const Body = landedBody ?? ColumnBody;
    //  A foot that moves stands a new body, rather than swapping the
    //  meshes' geometry under the renderer.
    return (
        <group ref={groupRef} visible={false}>
            {foot && (
                <Suspense fallback={<PlainColumn radius={fullRadius} />}>
                    <Body
                        key={`${foot.x},${foot.y},${foot.z}`}
                        foot={foot}
                        radius={fullRadius}
                        readSeconds={readSeconds}
                        glow={isHome ? glow.current : undefined}
                    />
                </Suspense>
            )}
        </group>
    );
}

/** The column as a plain opaque cylinder and its lid, from the first
 *  load, at the smoke's own 192 segments: it stands under the held load
 *  while the smoke's code lands, so nothing inside the reach shows
 *  meanwhile. No page plays with it: a load that fails stops the page. */
function PlainColumn({ radius }: { radius: number }) {
    const { lidHeight, footDepth } = columnShape;
    return (
        <>
            <mesh
                name="first-dusk-plain-column"
                position={[0, (lidHeight - footDepth) / 2, 0]}
            >
                <cylinderGeometry
                    args={[radius, radius, lidHeight + footDepth, 192, 1, true]}
                />
                <meshBasicMaterial color={plainColour} side={DoubleSide} />
            </mesh>
            <mesh position={[0, lidHeight, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                <circleGeometry args={[radius, 192]} />
                <meshBasicMaterial color={plainColour} side={FrontSide} />
            </mesh>
        </>
    );
}

const plainColour = "#07090c";

/** A column round each claim whose home night runs or has just ended,
 *  its first bell's own dusk or the world's night, and the Pine's dark. */
export function FirstDuskViews() {
    //  The page's load holds until the column's code lands, so its cover
    //  never lifts on a page that could not draw a column as the others
    //  do. A load that fails throws to the game's failure screen, which
    //  says so and offers a reload, rather than holding for good.
    const [isLanded, setIsLanded] = useState(landedBody !== undefined);
    const [failure, setFailure] = useState<ColumnLoadError>();
    useEffect(() => {
        let isMounted = true;
        loadColumnBody().then(
            () => isMounted && setIsLanded(true),
            (error: ColumnLoadError) => isMounted && setFailure(error),
        );
        return () => {
            isMounted = false;
        };
    }, []);
    useLoadingHold("first bell's column", !isLanded);
    if (failure) throw failure;
    const sieges = useQuery(SiegeTrait);
    //  The column's materials, held from the load, so a bell's column
    //  draws with materials whose programs are already built.
    const Warm = isLanded ? landedWarm : undefined;
    return (
        <>
            {Warm && <Warm />}
            {sieges.map((entity) => (
                <FirstDuskWhenOwn key={entity} entity={entity} />
            ))}
        </>
    );
}

/** The column of `entity`'s siege: a home night's, its first bell's own
 *  dusk or on the world's night, where the arena's wall stands, or the
 *  Pine's event's dark, whose smoke moves from its ring. */
function FirstDuskWhenOwn({ entity }: { entity: Entity }) {
    const world = useWorld();
    const record = useTrait(entity, SiegeTrait);
    const isPine = useTrait(entity, PineEventTrait) !== undefined;
    if (!record) return null;
    if (isPine)
        return (
            <FirstDuskColumn
                entity={entity}
                duskAtSeconds={record.rungAtSeconds}
                fullRadius={pineDarkRadius}
            />
        );
    if (!record.lantern) return null;
    const rim = readNightRim(world, entity, record.lantern);
    const isOwnDusk = isFirstDusk(record);
    return (
        <FirstDuskColumn
            entity={entity}
            duskAtSeconds={
                isOwnDusk ? record.duskAtSeconds : record.rungAtSeconds
            }
            fullRadius={rim + firstDuskReach}
            rim={rim}
            isWorldNight={!isOwnDusk}
        />
    );
}
