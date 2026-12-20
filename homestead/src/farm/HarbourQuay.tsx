import {
    box,
    Entity,
    Hud,
    Image,
    Interact,
    InteractPrompt,
    Row,
    Text,
    useCharacter,
    useTrait,
    useWorld,
    useWorldRead,
    Views,
} from "@spawnite/engine";
import { useFrame } from "@react-three/fiber";
import type { Entity as EntityHandle, World } from "@spawnite/engine/core";
import { useLayoutEffect, useMemo, useRef } from "react";
import type { Group } from "three";
import {
    BuildingSite,
    buildingSiteFields,
    buildHouse,
    BuildStageTrait,
    fenceFields,
    House,
    houseFields,
    NoticeBoard,
    noticeBoardFields,
    RoofTexture,
    Ship,
    shipFields,
    ShipSail,
    SiteStage,
    WallTexture,
} from "../kits/diorama-village";
import { KitStillContext } from "../kits/diorama-village/kitMesh";
import { ShipLines, MooringPosts } from "./ShipLines";
import { harbourPlaces, harbourWaterOffset } from "../maps/harbourPlaces";
import { LarderKind } from "./larder";
import { LarderStack } from "./LarderStack";
import { goalPictures } from "./goalPictures";
import { isPlayerNear } from "./nearPlayer";
import {
    farmPressPromptClass,
    farmPromptClass,
    readFarmPromptHeight,
} from "./prompt";
import {
    BerthTrait,
    findQuay,
    findShipOrder,
    isQuayBuilt,
    QuayTrait,
    quayRules,
    readNextDockHours,
    isShipBerthed,
    readBerthRefusal,
    readPassageShare,
    readShipPhase,
    ShipPhase,
    type DockedShip,
} from "./quay";
import { readFarmHours } from "./farmHours";
import { PromptFace } from "./PricedPrompt";
import { ShipOrderPanel } from "./ShipCard";
import { FarmCalendarTrait } from "./weather";
import { SiteGate, type GateFence } from "./SiteGate";
import { ThingTag } from "./ThingTag";

//  The harbour quay: shut behind its gate as a building site, two
//  warehouses rising a stage at each press that pays one, and once built,
//  a ship a day moored off the pier's head with its order over it, and a
//  board at the quay's head with the next ship's hour.

const flatGround = () => 0;

/** Metres over the quay's gate the foot of its plate stands: at the
 *  gate's foot, since the player presses it from behind as the camera
 *  looks, where a plate at the usual height covered the face. */
const quayPlateHeight = 0;

/** The gate's fence, as the map drew it before the quay was a site: 5 m
 *  of two rails, a post every 0.6 m. */
const gateFence: GateFence = {
    length: 5,
    fields: fenceFields.parse({ height: 1.3, railCount: 2, spacing: 0.6 }),
    seed: 320,
};

//  The warehouses rise as the site is paid for: the first's walls, the
//  second's, the first whole, then the second whole as the gate opens,
//  each from the frame the map drew before the quay was a site.
/** The stage each warehouse stands at, by the site's stages raised. */
const warehouseStages = [
    [SiteStage.Frame, SiteStage.Walls, SiteStage.Walls, null, null],
    [SiteStage.Frame, SiteStage.Frame, SiteStage.Walls, SiteStage.Walls, null],
] as const;

/** A warehouse's walls, metres across and from front to back. */
export const warehouseSize = { width: 6, depth: 6 };
const warehouseSeeds = [323, 324] as const;

/** A warehouse, whole: planks under slate, a door and a hoist over it
 *  toward the lane's end of its front, a crate on its way up. */
const warehouseFields = houseFields.parse({
    ...warehouseSize,
    wall: WallTexture.Planks,
    roof: RoofTexture.Slate,
    chimney: false,
    flowerBoxes: false,
    doorOffset: -1.5,
    hoist: true,
    hoistCrate: true,
});

const warehouseWalls = buildHouse({
    fields: warehouseFields,
    seed: warehouseSeeds[0],
    readGroundHeight: flatGround,
}).collider;

/** What `Warehouse` takes: which of the two. */
interface WarehouseProps {
    index: 0 | 1;
}

/** One warehouse east of the lane, its front to the camera: a site at
 *  the stage the quay's site has raised it to, or whole. */
function Warehouse({ index }: WarehouseProps) {
    const world = useWorld();
    const stage = useWorldRead(
        () => findQuay(world)?.get(BuildStageTrait)?.stage ?? 0,
    );
    const site = warehouseStages[index][Math.min(stage, 4)];
    const seed = warehouseSeeds[index];
    const siteFields = useMemo(
        () =>
            site &&
            buildingSiteFields.parse({
                ...warehouseSize,
                stage: site,
                //  The doorway where the finished warehouse's door and step
                //  stand.
                doorOffset: warehouseFields.doorOffset,
            }),
        [site],
    );
    return (
        <Entity
            name={`warehouse ${index + 1}`}
            position={harbourPlaces.warehouses[index]}
            collider={warehouseWalls}
        >
            <Views>
                {siteFields ? (
                    <BuildingSite fields={siteFields} seed={seed} />
                ) : (
                    <House
                        fields={warehouseFields}
                        seed={seed}
                        readGroundHeight={flatGround}
                        seeThrough
                    />
                )}
            </Views>
        </Entity>
    );
}

/** The game hour `farmHours` falls at, as the clock reads it. */
export const formatHour = (farmHours: number) => {
    const dayMinutes = 24 * 60;
    //  Rounded whole first, so 7:59:45 reads 8:00, never 7:60.
    const minutes =
        ((Math.round(farmHours * 60) % dayMinutes) + dayMinutes) % dayMinutes;
    return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
};

/** Metres from the berth within which the ship's order shows. */
const cardReach = 9;

/** Whether the farmer stands within the ship's card's reach of the
 *  berth. */
function isNearBerth(world: World) {
    return isPlayerNear(world, {
        place: harbourPlaces.berth,
        reach: cardReach,
    });
}

/** Whether the ship's card shows over the berth: a ship berthed and the
 *  farmer within its reach. */
export const isShipCardShown = (world: World) =>
    isShipBerthed(world, findQuay(world)) && isNearBerth(world);

/** Metres south of its mooring a ship comes in from and goes to: past
 *  the map's south edge. */
const offshore = 16;

/** Metres west the ship stands off the pier as it turns to go, so its
 *  bow and bowsprit, 6.1 m from its middle, swing clear of the planks
 *  1.5 m east of its middle at the mooring. */
const standOff = 5;

/** The share of its time out a sailing ship spends turning about. */
const turnShare = 1 / 3;

/** A motion's eased share at `share` of its time. */
const easeOut = (share: number) => 1 - (1 - share) ** 3;

/** The share of `ship`'s order its loaded goods fill, which its deck
 *  shows. */
function readCargo(ship: Pick<DockedShip, "order" | "loaded">) {
    const items = findShipOrder(ship.order)?.items ?? {};
    const total = Object.values(items).reduce((sum, count) => sum + count, 0);
    const held = Object.values(ship.loaded).reduce(
        (sum, count) => sum + count,
        0,
    );
    return total > 0 ? held / total : 0;
}

/** Places `group` at the mooring, as a ship ends coming in. */
function placeMoored(group: Group) {
    group.position.set(0, 0, 0);
    group.rotation.set(0, Math.PI, 0);
}

/** Places `group` where `ship` is in its passage at `nowHours`: in from
 *  the south as it comes, at the mooring once berthed, and turned about
 *  and out again as it leaves. */
function placeShip(group: Group, ship: DockedShip, nowHours: number) {
    const share = readPassageShare(ship, nowHours);
    //  The kit's ship's bow is its +z: turned about, it points north.
    if (ship.sailedAtHours === null) {
        group.position.set(0, 0, offshore * (1 - easeOut(share)));
        group.rotation.set(0, Math.PI, 0);
        return;
    }
    const turn = easeOut(Math.min(1, share / turnShare));
    const out = Math.max(0, (share - turnShare) / (1 - turnShare));
    group.position.set(-standOff * turn, 0, offshore * out ** 2);
    group.rotation.set(0, Math.PI + Math.PI * turn, 0);
}

/** The quay's ship, drawn where its record and the farm's hour put it:
 *  coming in with its sail set, berthed with its sail furled and its
 *  ropes and gangplank to the pier, and sailing out with its crates.
 *  A mount, a reload or a return mid-passage draws it as a watcher sees
 *  it. */
function QuayShip({ quay }: QuayPartProps) {
    const world = useWorld();
    const ship = useTrait(quay, QuayTrait)?.ship ?? null;
    //  Each read takes the quay's record as it stands, never the render's.
    const readShip = () => quay.get(QuayTrait)?.ship ?? null;
    const phase = useWorldRead(() => {
        const now = readShip();
        return now ? readShipPhase(now, readFarmHours(world)) : null;
    });
    const group = useRef<Group>(null);
    const isBerthed = phase === ShipPhase.Berthed;
    //  Moored in the commit that casts it still, before its meshes join
    //  the cached shadow in their effects, which read where it stands.
    useLayoutEffect(() => {
        if (isBerthed && group.current) placeMoored(group.current);
    }, [isBerthed]);
    useFrame(() => {
        const now = readShip();
        if (!group.current || !now) return;
        //  Held at the mooring until the render casts it live: a still
        //  ship that moved would redraw the cached shadow.
        if (isBerthed) placeMoored(group.current);
        else placeShip(group.current, now, readFarmHours(world));
    });
    const cargo = ship ? readCargo(ship) : 0;
    const fields = useMemo(
        () =>
            shipFields.parse({
                sail: isBerthed ? ShipSail.Furled : ShipSail.Set,
                cargo,
            }),
        [isBerthed, cargo],
    );
    if (!ship || phase === ShipPhase.Gone) return null;
    return (
        <>
            {/* Still at the berth, where it stands for hours, so the
                cached shadow holds it at every quality level. It casts
                live as placeShip moves it in and out. */}
            <KitStillContext value={isBerthed}>
                <group position={harbourPlaces.mooring}>
                    <group ref={group}>
                        <Ship
                            fields={fields}
                            waterHeight={harbourWaterOffset}
                        />
                    </group>
                </group>
            </KitStillContext>
            {isBerthed && <ShipLines length={fields.length} />}
        </>
    );
}

/** What the quay's parts past its gate take: the quay's site. */
interface QuayPartProps {
    quay: EntityHandle;
}

/** The pier's head where the ship moors: a press there loads the ship
 *  from the bag while one is at the quay, with its order over it. With
 *  none of its goods in the bag, the prompt says so in words, as a refused
 *  hire says what it lacks, and the order over it names each good. */
function Berth({ quay }: QuayPartProps) {
    const world = useWorld();
    const character = useCharacter();
    const record = useTrait(quay, QuayTrait)?.ship;
    const isBerthed = useWorldRead(() => isShipBerthed(world, quay));
    const ship = isBerthed ? record : null;
    const isNear = useWorldRead(() => isNearBerth(world));
    const refusal = useWorldRead(() =>
        readBerthRefusal(world, quay, character),
    );
    return (
        <Entity
            name="the pier's berth"
            position={harbourPlaces.berth}
            traits={[BerthTrait({ quay })]}
        >
            {ship && (
                <>
                    <Interact
                        prompt={refusal ?? "Load the ship"}
                        radius={1.6}
                    />
                    <InteractPrompt
                        className={farmPressPromptClass}
                        promptHeight={readFarmPromptHeight(1.6)}
                    >
                        <PromptFace word={refusal ?? "Load"} />
                    </InteractPrompt>
                </>
            )}
            <Views>
                {ship && isNear && (
                    <Hud>
                        <ShipOrderPanel ship={ship} />
                    </Hud>
                )}
            </Views>
        </Entity>
    );
}

const boardFields = noticeBoardFields.parse({ width: 1, roof: true });

/** The board at the quay's head: the hour the ship at the quay sails,
 *  or the hour the next one docks. */
function QuayBoard({ quay }: QuayPartProps) {
    const world = useWorld();
    const record = useTrait(quay, QuayTrait)?.ship;
    //  A ship casting off sails no more: the board shows the next one.
    const ship = record?.sailedAtHours === null ? record : null;
    const nextDockHours = useWorldRead(() => {
        const state = quay.get(QuayTrait);
        return state
            ? readNextDockHours(state, {
                  day: world.get(FarmCalendarTrait)?.day ?? 0,
                  nowHours: readFarmHours(world),
              })
            : 0;
    });
    return (
        <Entity
            name="the quay's board"
            position={harbourPlaces.quayBoard}
            collider={{
                shape: box({ size: [1.2, 2, 0.3] }),
                offset: [0, 1, 0],
            }}
        >
            <Views>
                <NoticeBoard
                    fields={boardFields}
                    readGroundHeight={flatGround}
                />
                <ThingTag position={[0, 2.7, 0]} className={farmPromptClass}>
                    <Row gap="xs" className="items-center">
                        <Image
                            src={goalPictures.ship}
                            label="Ship"
                            className="size-6"
                        />
                        <Text size="sm" className="font-semibold tabular-nums">
                            {ship
                                ? `Sails ${formatHour(ship.sailsAtHours)}`
                                : `Docks ${formatHour(nextDockHours)}`}
                        </Text>
                    </Row>
                </ThingTag>
            </Views>
        </Entity>
    );
}

/** The quay, whole: its site at the gate, its warehouses, and once built
 *  its board, its berth, the ship at it and the store on the lane at the
 *  north warehouse's west end. */
export function HarbourQuay() {
    const world = useWorld();
    const quay = useWorldRead(() => findQuay(world));
    const isBuilt = useWorldRead(() => isQuayBuilt(quay));
    return (
        <>
            <SiteGate
                name="the quay's site"
                gateName="the quay's gate"
                word="Build the quay"
                position={harbourPlaces.quayGate}
                rules={quayRules}
                fence={gateFence}
                traits={[QuayTrait()]}
                isBuilt={isBuilt}
                promptHeight={quayPlateHeight}
            />
            <Warehouse index={0} />
            <Warehouse index={1} />
            {isBuilt && (
                <Views>
                    <MooringPosts />
                </Views>
            )}
            {quay && isBuilt && (
                <>
                    <Berth quay={quay} />
                    <QuayBoard quay={quay} />
                    <LarderStack
                        position={harbourPlaces.store}
                        kind={LarderKind.Store}
                    />
                    <Views>
                        <QuayShip quay={quay} />
                    </Views>
                </>
            )}
        </>
    );
}
