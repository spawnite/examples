import leafBurst from "@spawnite/assets/particles/leaf-burst.json";
import meleePuff from "@spawnite/assets/particles/melee-puff.json";
import {
    type InstancePlacement,
    InstancedModel,
    type ParticleEffect,
    useEvent,
    useParticles,
    useWorldRead,
    WaterContactFoam,
} from "@spawnite/engine";
import { readIslandGround } from "./islandGround";
import { readCargo } from "@spawnite/engine/carrying";
import type { World } from "@spawnite/engine/core";
import { Recipe } from "../juice/recipes";
import { isFeatureOpen } from "../juice/upgrades";
import { IslandFeature } from "../land/levels";
import { useJuicery } from "./ChainViews";
import { RisingWhenOpen } from "./Rising";
import {
    boardwalkDeck,
    hidingPlaceSpots,
    PlotCrop,
    sandbar,
    trailBoardCentre,
    trailBoardFoot,
    trailheadZone,
    wildTreeSpots,
    type Spot,
} from "../land/layout";
import {
    findHidingPlace,
    findWildTree,
    HidingPlace,
    HidingPlaceSearchedEvent,
    isTideWaiting,
    limeCutting,
    orangeCutting,
    readTrail,
    recipePage,
    trailDiscoveries,
    WildTree,
} from "../trail/trail";
import { findTrailIndex } from "../workers/trailStops";
import { TapKind, type TapTarget } from "../controls/tap";
import { FindMarks } from "./FindMarks";
import { GlintPoints } from "./glints";
import { pennantFoot } from "./boardwalk";
import { cropTrees } from "./orchardTrees";
import { hashPoint } from "./scatter";

//  The mangrove trail's plants: the mangroves standing in the shallows
//  either side of the boardwalk, which the sea rings with foam as it does
//  the rocks, and the two wild trees on the sandbar, an orchard's trees
//  grown small and crooked. The boardwalk is in the island's woodwork.

/** Each mangrove: where it stands and its size, a 620-triangle model
 *  about 5 m across its roots. The hollow root's and the heron's nest's
 *  hiding places each stand in one. */
export const mangroves: [x: number, z: number, size: number][] = [
    //  Inside the loop, where no crown hides the boardwalk from the
    //  camera, which looks from the south.
    [-23.2, 31.4, 0.7],
    [-20.4, 32.3, 0.5],
    //  Behind the loop, north and west of it.
    [-24.9, 26.6, 0.75],
    [-28.6, 28.2, 0.8],
    [-31.9, 29.8, 0.7],
    //  South of it, small, the heron's among them.
    [-22.3, 37, 0.65],
    [-16.6, 34.4, 0.6],
];

/** The model's roots run this far below its waterline, to its lowest
 *  point, which a placement stands on. */
export const rootDepth = 0.7;

const mangrovePlacements: InstancePlacement[] = mangroves.map(
    ([x, z, size]) => ({
        position: [x, -rootDepth * size, z],
        yawRadians: hashPoint(x, z, 31) * Math.PI * 2,
        scale: size,
    }),
);

/** A wild tree: an orchard tree's model, two thirds its size and squat. */
function layWildTree(
    [x, z]: [x: number, z: number],
    heightAt: (x: number, z: number) => number,
): InstancePlacement {
    return {
        position: [x, heightAt(x, z), z],
        yawRadians: hashPoint(x, z, 32) * Math.PI * 2,
        scale: [2.1, 2.0, 2.1],
    };
}

/** Where the heron stands fishing, at the sandbar's west shore. */
const heronSpot: [x: number, z: number] = [-31.2, 31.2];

/** A hiding place drawn two ways: as a tide leaves it, and once a crew
 *  has searched it. */
interface HidingPlacePlacements {
    unsearched: InstancePlacement;
    searched: InstancePlacement;
}

/** The trail's pieces that stand on the ground, laid at the first draw
 *  from the registered map: a room draws nothing and lays none. */
interface Laid {
    wildLime: InstancePlacement;
    wildOrange: InstancePlacement;
    crate: InstancePlacement;
    /** The crate's lid, on it, or off and lying beside it. */
    crateLid: HidingPlacePlacements;
    /** The crab pot, hung in the water to its float, or hauled up and
     *  set down on the boardwalk. */
    crabPot: HidingPlacePlacements;
    /** The bottle, half buried, or pulled out and stood beside its hole. */
    bottle: HidingPlacePlacements;
    /** The rowboat, run up the sandbar, which a search turns over. */
    rowboat: InstancePlacement;
    heron: InstancePlacement;
    pennant: InstancePlacement;
    /** The foot of the board's face, where its pins are measured from. */
    board: Spot;
}

/** Kenney's crate's walls stand this high, where its lid rests. */
const crateWallTop = 0.604;
const crateScale = 1.4;
const crateTurnRadians = 0.7;
const bottleScale = 2.2;
/** Metres of the half-buried bottle under the sand. */
const bottleBuried = 0.5;

let laid: Laid | undefined;

function readLaid(): Laid {
    if (laid) return laid;
    const ground = readIslandGround();
    const heightAt = (x: number, z: number) => ground.readHeightAt({ x, z });
    const onGround = (
        [x, z]: readonly [x: number, z: number],
        turn: number,
        scale: number,
    ): InstancePlacement => ({
        position: [x, Math.max(heightAt(x, z), 0) - 0.05, z],
        yawRadians: turn,
        scale,
    });
    const [crateX, crateZ] = hidingPlaceSpots.crate;
    const crate = onGround(
        hidingPlaceSpots.crate,
        crateTurnRadians,
        crateScale,
    );
    const [potX, potZ] = hidingPlaceSpots["crab-pot"];
    const [bottleX, bottleZ] = hidingPlaceSpots.bottle;
    const bottle = onGround(hidingPlaceSpots.bottle, 0.3, bottleScale);
    const [boardX, boardZ] = trailBoardCentre;
    laid = {
        wildLime: layWildTree(wildTreeSpots.lime, heightAt),
        wildOrange: layWildTree(wildTreeSpots.orange, heightAt),
        crate,
        crateLid: {
            unsearched: {
                ...crate,
                position: [
                    crateX,
                    crate.position[1] + crateWallTop * crateScale,
                    crateZ,
                ],
            },
            //  Off toward the camera, and turned as if dropped there.
            searched: onGround(
                [crateX + 0.9, crateZ + 1],
                crateTurnRadians + 0.6,
                crateScale,
            ),
        },
        crabPot: {
            unsearched: { position: [potX, -0.28, potZ], yawRadians: 0.4 },
            //  On the deck inside the rail it hung from.
            searched: {
                position: [potX - 0.65, boardwalkDeck, potZ - 0.2],
                yawRadians: 1.1,
            },
        },
        bottle: {
            unsearched: {
                ...bottle,
                position: [bottleX, bottle.position[1] - bottleBuried, bottleZ],
            },
            searched: onGround(
                [bottleX + 0.5, bottleZ + 0.4],
                1.2,
                bottleScale,
            ),
        },
        //  Run up the sandbar bow first, its stern in the water.
        rowboat: onGround(hidingPlaceSpots.rowboat, -1.1, 1),
        heron: onGround(heronSpot, -1.9, 1),
        pennant: {
            position: pennantFoot(ground),
            yawRadians: 0.3,
            scale: 1.2,
        },
        board: [
            boardX,
            heightAt(boardX, boardZ) + trailBoardFoot,
            boardZ + boardHalfThickness,
        ],
    };
    return laid;
}

/** Where the trail's views rise from: the sea between its trailhead and
 *  its sandbar. */
export const trailFoot: [x: number, y: number, z: number] = [
    (trailheadZone.centre[0] + sandbar.centre[0]) / 2,
    0,
    (trailheadZone.centre[1] + sandbar.centre[1]) / 2,
];

export function MangroveTrail() {
    //  The trail runs from the beach of the level that opens it out to
    //  its sandbar, which a smaller island's sea covers.
    return (
        <RisingWhenOpen
            isOpen={isFeatureOpen(useJuicery(), IslandFeature.Island)}
            foot={trailFoot}
            group="trail"
        >
            <TrailViews />
        </RisingWhenOpen>
    );
}

function TrailViews() {
    const trail = readLaid();
    return (
        <>
            <WaterContactFoam>
                <InstancedModel
                    model="mangrove"
                    instances={mangrovePlacements}
                />
            </WaterContactFoam>
            <InstancedModel
                model={cropTrees[PlotCrop.Lime]}
                instances={[trail.wildLime]}
            />
            <InstancedModel
                model={cropTrees[PlotCrop.Orange]}
                instances={[trail.wildOrange]}
            />
            <InstancedModel model="crate" instances={[trail.crate]} />
            <InstancedModel model="heron" instances={[trail.heron]} />
            <TrailState laid={trail} />
            <SearchBeats />
        </>
    );
}

/** Each find's model as it waits on the trail, by its good. */
const findModels: Record<string, string> = {
    [limeCutting.name]: "cutting-lime",
    [orangeCutting.name]: "cutting-orange",
    [recipePage.name]: "recipe-page",
};

/** A find in a hiding place lies a little over the sand or the water,
 *  three times its carried size, so it reads from the core camera. */
const findLift = 0.35;
const findScale = 3;

/** Where a wild tree's cutting stands, on the sandbar's ground and clear
 *  of both canopies as the core camera sees them, as tall as a sapling. */
const cuttingSpots: Record<WildTree, Spot> = {
    [WildTree.Lime]: [-30.9, 0.19, 32.1],
    [WildTree.Orange]: [-27.6, 0.33, 32.9],
};
const cuttingScale = 4.5;

/** Where a searched place's find lies when not at the place itself: the
 *  rowboat's page beside the hull a search turns over, on the sandbar. */
const revealSpots: Partial<Record<HidingPlace, [x: number, z: number]>> = {
    [HidingPlace.Rowboat]: [-30.7, 33.9],
};

/** A find waiting to be taken: its model, where it lies and its size,
 *  its HUD picture for its mark, which shares its good's name, and the
 *  trail place that holds it. */
interface WaitingFind {
    model: string;
    at: Spot;
    scale: number;
    picture: string;
    target: TapTarget;
}

/** What the trail shows: whether a tide waits, each find a player can
 *  see, revealed in a searched hiding place or on its tree, and the
 *  heron. */
function readTrailLook(world: World): TrailLook {
    const trail = readTrail(world);
    const finds: WaitingFind[] = [];
    for (const place of Object.values(HidingPlace)) {
        if (!trail?.searched.includes(place)) continue;
        const entity = findHidingPlace(world, place);
        const [item] = entity ? readCargo(entity) : [];
        const [x, z] = revealSpots[place] ?? hidingPlaceSpots[place];
        if (item)
            finds.push({
                model: findModels[item.cargo],
                at: [x, findLift, z],
                scale: findScale,
                picture: item.cargo,
                target: { kind: TapKind.Trail, index: findTrailIndex(place) },
            });
    }
    for (const tree of Object.values(WildTree)) {
        const entity = findWildTree(world, tree);
        const [item] = entity ? readCargo(entity) : [];
        if (item)
            finds.push({
                model: findModels[item.cargo],
                at: cuttingSpots[tree],
                scale: cuttingScale,
                picture: item.cargo,
                target: { kind: TapKind.Trail, index: findTrailIndex(tree) },
            });
    }
    return {
        isWaiting: isTideWaiting(trail),
        finds,
        isAwarded: (trail?.awardedAtSeconds ?? 0) > 0,
        searched: [...(trail?.searched ?? [])],
        filled: trail?.journal.map(({ entry }) => entry) ?? [],
    };
}

interface TrailLook {
    isWaiting: boolean;
    finds: WaitingFind[];
    isAwarded: boolean;
    searched: HidingPlace[];
    /** The journal's entries filled, each pinned on the board. */
    filled: string[];
}

/** The glints' pale gold at their brightest. */
const findTint = [1, 0.95, 0.7] as const;

interface TrailStateProps {
    laid: Laid;
}

/** The pennant while a tide waits, each hiding place as searched or not,
 *  each find waiting to be taken with a glint over it, the marks over
 *  what the tide has left, each find come
 *  home pinned on the board, and the carved heron on the trailhead's post
 *  once the journal fills. */
function TrailState({ laid }: TrailStateProps) {
    const look = useWorldRead(readTrailLook);
    const pickLook = (
        place: HidingPlace,
        { searched, unsearched }: HidingPlacePlacements,
    ) => (look.searched.includes(place) ? searched : unsearched);
    const byModel = new Map<string, InstancePlacement[]>();
    const glints: number[] = [];
    for (const {
        model,
        at: [x, y, z],
        scale,
    } of look.finds) {
        const placements = byModel.get(model) ?? [];
        placements.push({
            position: [x, y, z],
            yawRadians: hashPoint(x, z, 33) * Math.PI * 2,
            scale,
        });
        byModel.set(model, placements);
        glints.push(x, y + 0.6, z);
    }
    for (const { model, placement } of listBoardPins(laid.board, look.filled))
        byModel.set(model, [...(byModel.get(model) ?? []), placement]);
    const [postX, postZ] = trailheadZone.centre;
    return (
        <>
            {look.isWaiting && (
                <InstancedModel model="flag-high" instances={[laid.pennant]} />
            )}
            <InstancedModel
                model="crate-lid"
                instances={[pickLook(HidingPlace.Crate, laid.crateLid)]}
            />
            <InstancedModel
                model="crab-pot"
                instances={[pickLook(HidingPlace.CrabPot, laid.crabPot)]}
            />
            <InstancedModel
                model="rowboat"
                instances={[
                    look.searched.includes(HidingPlace.Rowboat)
                        ? { ...laid.rowboat, rotation: keelUp }
                        : laid.rowboat,
                ]}
            />
            <InstancedModel
                model="juice-bottle-lime"
                instances={[pickLook(HidingPlace.Bottle, laid.bottle)]}
            />
            {[...byModel].map(([model, placements]) => (
                <InstancedModel
                    key={model}
                    model={model}
                    instances={placements}
                />
            ))}
            <GlintPoints at={glints} tint={findTint} />
            <FindMarks
                isWaiting={look.isWaiting}
                finds={look.finds}
                searched={look.searched}
            />
            {look.isAwarded && (
                <InstancedModel
                    model="heron"
                    instances={[
                        {
                            position: [postX - 0.7, 2.05, postZ],
                            yawRadians: 0.4,
                            scale: 0.45,
                            tint: "#c08a52",
                        },
                    ]}
                />
            )}
        </>
    );
}

/** The rowboat turned keel up where it lay, rolled about its length. */
const keelUp = [0, 0, Math.PI] as const;

/** Half the board's thickness: its pins hang on its face. */
const boardHalfThickness = 0.035;
/** A pin's size over its model's, so a pinned page reads from the work
 *  camera. */
const pinScale = 1.3;
/** Each pin's place on the board's face, in metres across from its middle
 *  and up from its foot: a page's copy along the top row in the pages'
 *  order, a cutting's pressed leaf along the row under it, and the
 *  Cooler's first bottle on the shelf at the foot. */
const pageRow = { up: 0.52, across: [-0.38, 0, 0.38] };
const leafRow = { up: 0.06, across: [-0.38, -0.06] };
const shelfSpot = { across: 0.36, forward: 0.06 };
const shelfBottleScale = 0.75;

/** The pressed leaf a cutting pins, by its good. */
const pressedLeaves: Record<string, string> = {
    [limeCutting.name]: "pressed-leaf-lime",
    [orangeCutting.name]: "pressed-leaf-orange",
};

interface BoardPin {
    model: string;
    placement: InstancePlacement;
}

/** The board's pins for the journal's `filled` entries, from `foot`, the
 *  foot of the board's face. */
export function listBoardPins(
    [x, y, z]: Spot,
    filled: readonly string[],
): BoardPin[] {
    const pin = (model: string, across: number, up: number): BoardPin => ({
        model,
        placement: { position: [x + across, y + up, z], scale: pinScale },
    });
    const pages = trailDiscoveries.filter(({ cargo }) => cargo === recipePage);
    const cuttings = trailDiscoveries.filter(
        ({ cargo }) => cargo !== recipePage,
    );
    const pins = [
        ...pages.flatMap(({ id }, index) =>
            filled.includes(id)
                ? [pin("pinned-page", pageRow.across[index], pageRow.up)]
                : [],
        ),
        ...cuttings.flatMap(({ id, cargo }, index) =>
            filled.includes(id)
                ? [
                      pin(
                          pressedLeaves[cargo.name],
                          leafRow.across[index],
                          leafRow.up,
                      ),
                  ]
                : [],
        ),
    ];
    if (filled.includes(Recipe.MangroveCooler))
        pins.push({
            model: "juice-bottle-mangrove-cooler",
            placement: {
                position: [x + shelfSpot.across, y, z + shelfSpot.forward],
                yawRadians: -0.3,
                scale: shelfBottleScale,
            },
        });
    return pins;
}

/** What a search throws up at each hiding place: leaves from the plants,
 *  a puff of spray or sand from the rest. */
const searchBursts: Record<HidingPlace, ParticleEffect> = {
    [HidingPlace.CrabPot]: meleePuff,
    [HidingPlace.HollowRoot]: leafBurst,
    [HidingPlace.HeronNest]: leafBurst,
    [HidingPlace.Crate]: meleePuff,
    [HidingPlace.Rowboat]: meleePuff,
    [HidingPlace.Bottle]: meleePuff,
};

/** Every search shows something for a second, whatever it finds. */
function SearchBeats() {
    const particles = useParticles();
    useEvent(HidingPlaceSearchedEvent, ({ record: { place } }) => {
        const [x, z] = hidingPlaceSpots[place];
        particles.spawn(searchBursts[place], {
            at: { x, y: findLift + 0.4, z },
        });
    });
    return null;
}
