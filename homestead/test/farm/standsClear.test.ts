// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Position } from "@spawnite/engine";
import { cartTrail } from "../../src/farm/Carter";
import * as days from "../../src/farm/days";
import { readJobLayout } from "../../src/farm/jobLayouts";
import { placeWorkshopStand } from "../../src/farm/jobs";
import {
    FarmMap,
    isSignpostMap,
    readRoadInward,
    roads,
} from "../../src/farm/maps";
import { farmCameraPitch } from "../../src/farm/prompt";
import { signpostPlaces, signpostReach } from "../../src/farm/signposts";
import {
    signpostProportions,
    handcartProportions,
    type Exit,
    type Place,
    type Schedule,
} from "../../src/kits/diorama-village";

//  Where a player arrives on a map by a road, and where a player presses
//  a building, against where the map's villagers stand and walk, so a
//  moved post, exit, arrival or press point that stands the farmer
//  inside a villager or a cart, or hands a villager a building's press,
//  fails here rather than in play.

/** Metres an arrival keeps from a villager's post, a cart or a villager's
 *  way in from an exit: the farmer's body and a villager's side by side,
 *  a cart's half width, and the sway of a villager's path off its exit's
 *  line, which on the farm's road reads 0.65 m. */
const clearance = 1.5;

/** Metres a villager walks in from its exit along its facing before its
 *  path turns toward its stop: the stretch a player who arrives by the
 *  same road would stand in. */
const exitLane = 6;

/** Metres a road's landing keeps past its signpost's press reach, so the
 *  farmer walks in with no travel prompt over them. */
const signpostClearance = 0.5;

/** The ground point `metres` along `facingRadians` from `at`, 0 facing
 *  north, toward -z. */
const readAhead = (
    [x, , z]: Position,
    facingRadians: number,
    metres: number,
): readonly [number, number] => [
    x - Math.sin(facingRadians) * metres,
    z - Math.cos(facingRadians) * metres,
];

/** Ground metres from `[x, z]` to the segment from `start` to `end`. */
function readSegmentDistance(
    [x, z]: readonly [number, number],
    start: readonly [number, number],
    end: readonly [number, number],
) {
    const [startX, startZ] = start;
    const alongX = end[0] - startX;
    const alongZ = end[1] - startZ;
    const lengthSquared = alongX * alongX + alongZ * alongZ;
    const share =
        lengthSquared === 0
            ? 0
            : Math.min(
                  1,
                  Math.max(
                      0,
                      ((x - startX) * alongX + (z - startZ) * alongZ) /
                          lengthSquared,
                  ),
              );
    return Math.hypot(
        x - (startX + alongX * share),
        z - (startZ + alongZ * share),
    );
}

const isSchedule = (value: unknown): value is Schedule =>
    typeof value === "object" &&
    value !== null &&
    "stops" in value &&
    "places" in value;

/** The map each record of places that names no scene stands on, by the
 *  villagers whose days it holds. */
const recordScenes = new Map<object, FarmMap>([
    [days.farmPlaces, FarmMap.Farm],
    [days.brookPlaces, FarmMap.Village],
    [days.hillPlaces, FarmMap.Harbour],
    [days.harbourDayPlaces, FarmMap.Harbour],
]);

/** Every schedule `days` exports, alone or in a record by job or shop,
 *  as `jobDays`, `customerDays` and `shopDays` keep theirs. */
const schedules = new Set(
    Object.values(days).flatMap((value) =>
        isSchedule(value)
            ? [value]
            : typeof value === "object" && value !== null
              ? Object.values(value).filter(isSchedule)
              : [],
    ),
);

/** Every place a villager's day stands it, with the map it stands on. */
const places: readonly (Place & { map: string | undefined })[] = [
    ...schedules,
].flatMap((schedule) =>
    Object.values(schedule.places).map((place) => ({
        ...place,
        map: place.scene ?? recordScenes.get(schedule.places),
    })),
);

it("knows the map of every villager's place", () => {
    expect(places.filter(({ map }) => !map).map(({ name }) => name)).toEqual(
        [],
    );
});

/** Every exit a villager comes out of onto a map. */
const exits: readonly Exit[] = [days.farmExits, days.mineExits].flatMap(
    (pairs) => Object.values(pairs).flatMap((pair) => Object.values(pair)),
);

/** Each of Tobin's posts where his cart stands parked behind him. */
const cartPosts = [days.tobinPlaces.farm, days.tobinPlaces.larder];

/** Metres a signpost's board reaches from its post, either way: its
 *  length, its point and the gap at the post. */
const boardReach =
    0.02 + signpostProportions.boardLength + signpostProportions.point;

/** Metres a board's turn swings its far end north or south of its post. */
const boardSwing = 0.5;

/** Metres either side of a character's middle, and its height, that the
 *  camera draws. */
const characterDrawn = { halfWidth: 0.3, height: 1.9 } as const;

//  The farm camera looks north down its pitch from 20 m off, near enough
//  to a parallel view that a point's place on the screen is its east
//  offset and its height less its distance south, foreshortened by the
//  pitch.
/** Whether a signpost `east` metres east and `south` metres south of an
 *  arrival draws its board over the character standing there. */
function isBoardOverArrival(east: number, south: number) {
    if (Math.abs(east) > boardReach + characterDrawn.halfWidth) return false;
    const pitch = (farmCameraPitch * Math.PI) / 180;
    const { firstBoard, boardHeight } = signpostProportions;
    const readRise = (height: number, metresSouth: number) =>
        height * Math.cos(pitch) - metresSouth * Math.sin(pitch);
    const boardBottom = readRise(
        firstBoard - boardHeight / 2,
        south + boardSwing,
    );
    const boardTop = readRise(firstBoard + boardHeight / 2, south - boardSwing);
    const characterTop = readRise(characterDrawn.height, 0);
    return boardTop > 0 && boardBottom < characterTop;
}

describe("where a player arrives by a road", () => {
    //  The gate, the coaches and a push through a door read the road's way
    //  in from its facing, now the landing stands aside of the door.
    it.each(roads.map((road) => [`${road.from} from the ${road.to}`, road]))(
        "faces the landing on the %s in off its door",
        (_, road) => {
            const [inX, inZ] = readRoadInward(road);
            const toX = road.end.position[0] - road.position[0];
            const toZ = road.end.position[2] - road.position[2];
            const share = (inX * toX + inZ * toZ) / Math.hypot(toX, toZ);
            expect(share).toBeGreaterThan(0.5);
        },
    );

    it.each(
        roads.map((road) => [
            `${road.from} from the ${road.to}${road.door ? ` by the ${road.door} door` : ""}`,
            road,
        ]),
    )("on the %s stands clear of villagers, carts and signs", (_, road) => {
        const [x, , z] = road.end.position;
        const arrival = [x, z] as const;
        const faults: string[] = [];
        for (const exit of exits.filter(({ from }) => from === road.from)) {
            const step = readAhead(exit.step, exit.facingRadians, 0);
            const lane = readAhead(exit.step, exit.facingRadians, exitLane);
            const distance = readSegmentDistance(arrival, step, lane);
            if (distance < clearance)
                faults.push(
                    `${distance.toFixed(2)} m from the way in from the exit to the ${exit.to}`,
                );
        }
        for (const place of places.filter(({ map }) => map === road.from)) {
            const at = readAhead(place.at, 0, 0);
            const distance = Math.hypot(x - at[0], z - at[1]);
            if (distance < clearance + place.wander)
                faults.push(
                    `${distance.toFixed(2)} m from the place ${place.name}`,
                );
        }
        for (const post of cartPosts.filter(
            ({ scene }) => scene === road.from,
        )) {
            const facing = post.facingRadians ?? 0;
            const back = facing + Math.PI;
            const distance = readSegmentDistance(
                arrival,
                readAhead(post.at, back, 0),
                readAhead(
                    post.at,
                    back,
                    cartTrail + handcartProportions.length / 2,
                ),
            );
            if (distance < clearance)
                faults.push(
                    `${distance.toFixed(2)} m from Tobin's cart at ${post.name}`,
                );
        }
        if (isSignpostMap(road.from)) {
            const [signX, , signZ] = signpostPlaces[road.from];
            const distance = Math.hypot(x - signX, z - signZ);
            if (distance < signpostReach + signpostClearance)
                faults.push(
                    `${distance.toFixed(2)} m from the signpost, in its press`,
                );
            if (isBoardOverArrival(x - signX, signZ - z))
                faults.push("under the signpost's board as the camera sees it");
        }
        expect(faults).toEqual([]);
    });
});

/** Metres a villager's post keeps from a building's press point, past
 *  its wander: twice the 0.6 m before the point a player stands to press
 *  it, so the press point is always the nearer of the two to that player
 *  and the press finds the building. */
const pressClearance = 1.2;

describe("where a player presses a building", () => {
    it.each(
        Object.values(FarmMap).flatMap((map) => {
            const layout = readJobLayout(map);
            //  A till and a berth are where their keeper and carrier
            //  stand: the player presses the villager there.
            return layout
                ? [
                      ...Object.entries(layout.workshops),
                      ...Object.entries(layout.crates),
                      ...Object.entries(layout.larders),
                  ].map(([name, at]) => [`${map}'s ${name}`, map, at] as const)
                : [];
        }),
    )("at the %s stands clear of every villager's post", (_, map, press) => {
        const layout = readJobLayout(map);
        const posts = [
            //  A place behind a door is indoors, out of play.
            ...places
                .filter((place) => place.map === map && !place.door)
                .map(({ name, at, wander }) => ({ name, at, wander })),
            ...Object.entries(layout?.workshops ?? {}).map(([name, at]) => ({
                name: `the stand at the ${name}`,
                at: placeWorkshopStand(at),
                wander: 0,
            })),
        ];
        const faults = posts.flatMap(({ name, at, wander }) => {
            const distance = Math.hypot(at[0] - press[0], at[2] - press[2]);
            return distance < pressClearance + wander
                ? [`${distance.toFixed(2)} m from ${name}`]
                : [];
        });
        expect(faults).toEqual([]);
    });
});
