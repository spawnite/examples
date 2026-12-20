import { gladeGroundHeight } from "../maps/gladePlaces";
import { BirdCoat } from "./gladeCritterArt";

//  The motion of the glade's birds, apart from how GladeCritters.tsx draws
//  them: each frame moves a bird from its own state and the character's
//  place, so a test runs it with no page.

/** Where the birds peck and how they move. */
export const birdProportions = {
    /** Where the birds peck: each flock its home, and the spot it takes
     *  while the character stands by its home. They lie on the path's dirt
     *  and the bench's stony clearing, where no grass stands taller than a
     *  bird. The first home is up the path from the wake point, so a new
     *  player walks its flock into flight. */
    flocks: [
        {
            spots: [
                [-1, 3.1],
                [-1, -1.6],
            ],
            coats: [
                BirdCoat.Blue,
                BirdCoat.Brown,
                BirdCoat.Blue,
                BirdCoat.Brown,
            ],
        },
        {
            spots: [
                [4.4, -3.7],
                [6.4, -4.6],
            ],
            coats: [BirdCoat.Ginger, BirdCoat.Brown, BirdCoat.Ginger],
        },
        {
            spots: [
                [0, -8.3],
                [0.2, -5.4],
            ],
            coats: [BirdCoat.Brown, BirdCoat.Blue, BirdCoat.Brown],
        },
    ],
    /** Drawn this much larger than the sheet's scale, so it reads from
     *  the game's camera, as the butterflies do. */
    scale: 1.8,
    /** How far each bird of a flock keeps from the flock's spot. */
    spread: 0.5,
    /** It takes off as the character or the dog comes this near, each at a
     *  distance of its own, so a flock goes up one after another. */
    startleDistance: [2.7, 3.6],
    /** It lands back only with both of them this far off. */
    landDistance: 4.5,
    /** A hop's length and seconds, and the rest between hops. */
    hop: 0.35,
    hopSeconds: 0.22,
    hopGap: [0.8, 3],
    /** How far it hops from its own place. */
    wander: 0.4,
    /** It pecks between hops. */
    peckSeconds: 0.35,
    /** Its flight off: metres a second away and up, and flaps a
     *  second. */
    flySpeed: 4.5,
    climb: 2.4,
    flapHertz: 7,
    /** Above this over the ground it is out of sight among the
     *  crowns, and comes back this many seconds later. */
    goneHeight: 7,
    awaySeconds: [4, 7],
    /** Its glide in to land, from this far off and this high. */
    landFrom: [7, 6],
    landSeconds: 2.4,
} as const;

/** Rows down from the sheet's top, in the sheet's order. */
export enum BirdRow {
    Down = 0,
    Left = 1,
    Right = 2,
    Up = 3,
}

/** A small seeded random, so every page draws the same glade. */
export function createRandom(seed: number) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let mixed = state;
        mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
        mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
}

export type Random = ReturnType<typeof createRandom>;

export const between = (
    random: Random,
    [low, high]: readonly [number, number],
) => low + (high - low) * random();

/** Where the character stands on the ground, or far off with none. */
export interface CharacterPlace {
    x: number;
    z: number;
}
export const farAway: CharacterPlace = { x: 1e6, z: 1e6 };

/** Who the birds keep clear of: the character and the guide's dog. */
type Walkers = readonly CharacterPlace[];

/** Where the guide's dog stands, which its view writes each frame, or far
 *  off with none. */
export const guideDogPlace: CharacterPlace = { ...farAway };

export const flatDistance = (x: number, z: number, place: CharacterPlace) =>
    Math.hypot(x - place.x, z - place.z);

/** What a bird is doing. */
export enum BirdState {
    Ground = "ground",
    Flying = "flying",
    Away = "away",
    Landing = "landing",
}

/** Birds that keep to one spot together. */
interface Flock {
    spots: readonly (readonly [number, number])[];
    /** The spot its birds stand by or land on. It changes only with none
     *  of them down. */
    spot: number;
    birds: Bird[];
}

export interface Bird {
    random: Random;
    coat: BirdCoat;
    flock: Flock;
    /** Its own place by each of its flock's spots. */
    places: readonly (readonly [number, number])[];
    startleDistance: number;
    state: BirdState;
    x: number;
    y: number;
    z: number;
    /** Its way on the ground, or in flight. */
    row: BirdRow;
    isFacingLeft: boolean;
    /** Seconds into its state, and until its next act. */
    seconds: number;
    nextSeconds: number;
    /** A hop's start and end. */
    fromX: number;
    fromZ: number;
    toX: number;
    toZ: number;
    isHopping: boolean;
    /** Its flight's heading, and the landing glide's start. */
    awayX: number;
    awayZ: number;
}

export function createBirds() {
    const { spread, startleDistance, hopGap } = birdProportions;
    const birds: Bird[] = [];
    for (const { spots, coats } of birdProportions.flocks) {
        const flock: Flock = { spots, spot: 0, birds: [] };
        coats.forEach((coat, index) => {
            const random = createRandom((birds.length + 1) * 104729);
            //  Each bird's own place round its flock's spots.
            const angle = ((index + random() * 0.5) / coats.length) * 2;
            const offsetX = Math.cos(angle * Math.PI) * spread;
            const offsetZ = Math.sin(angle * Math.PI) * spread;
            const places = spots.map(
                ([x, z]) => [x + offsetX, z + offsetZ] as const,
            );
            const [x, z] = places[0];
            const bird: Bird = {
                random,
                coat,
                flock,
                places,
                startleDistance: between(random, startleDistance),
                state: BirdState.Ground,
                x,
                y: gladeGroundHeight,
                z,
                row: BirdRow.Down,
                isFacingLeft: false,
                seconds: 0,
                nextSeconds: between(random, hopGap),
                fromX: x,
                fromZ: z,
                toX: x,
                toZ: z,
                isHopping: false,
                awayX: 0,
                awayZ: 0,
            };
            flock.birds.push(bird);
            birds.push(bird);
        });
    }
    return birds;
}

/** The row a heading on the ground faces, as the kit's critters turn. */
function readBirdRow(x: number, z: number) {
    if (Math.abs(x) > Math.abs(z)) return x < 0 ? BirdRow.Left : BirdRow.Right;
    return z > 0 ? BirdRow.Down : BirdRow.Up;
}

function startFlight(bird: Bird, place: CharacterPlace) {
    let awayX = bird.x - place.x;
    let awayZ = bird.z - place.z;
    const length = Math.hypot(awayX, awayZ);
    if (length < 0.01 || place === farAway) {
        //  No one near, as at dusk: off toward the woods beyond.
        awayX = bird.x;
        awayZ = bird.z;
    }
    //  Each bird a little off the line, so a flock fans out as it goes.
    const heading = Math.atan2(awayZ, awayX) + (bird.random() - 0.5);
    bird.awayX = Math.cos(heading);
    bird.awayZ = Math.sin(heading);
    bird.state = BirdState.Flying;
    bird.seconds = 0;
    bird.isHopping = false;
    bird.isFacingLeft = bird.awayX < 0;
}

/** The one of `walkers` nearest `x` and `z`. */
const findNearest = (x: number, z: number, walkers: Walkers) =>
    walkers.reduce((nearest, walker) =>
        flatDistance(x, z, walker) < flatDistance(x, z, nearest)
            ? walker
            : nearest,
    );

/** Whether a bird back from the crowns may land now, and has its flock
 *  pick where: beside the birds already down, or with none down, on the
 *  first spot clear of every walker. */
function isSpotReady(flock: Flock, walkers: Walkers) {
    const isClear = ([x, z]: readonly [number, number]) =>
        flatDistance(x, z, findNearest(x, z, walkers)) >
        birdProportions.landDistance;
    const isAnyDown = flock.birds.some(
        ({ state }) =>
            state === BirdState.Ground || state === BirdState.Landing,
    );
    if (isAnyDown) return isClear(flock.spots[flock.spot]);
    const spot = flock.spots.findIndex(isClear);
    if (spot < 0) return false;
    flock.spot = spot;
    return true;
}

/** Puts a landing bird on its glide, and reads how much of it is done. */
function glide(bird: Bird) {
    const { landFrom, landSeconds } = birdProportions;
    const [spotX, spotZ] = bird.places[bird.flock.spot];
    const share = Math.min(1, bird.seconds / landSeconds);
    //  Eased out, so it slows to a stop on the grass.
    const left = (1 - share) ** 2;
    bird.x = spotX + bird.awayX * landFrom[0] * left;
    bird.z = spotZ;
    bird.y = gladeGroundHeight + landFrom[1] * left;
    return share;
}

/** Moves `bird` through one frame, shy of each of `walkers`. */
export function moveBird(
    bird: Bird,
    deltaSeconds: number,
    walkers: Walkers,
    isRoosting: boolean,
) {
    const proportions = birdProportions;
    bird.seconds += deltaSeconds;
    switch (bird.state) {
        case BirdState.Ground: {
            const walker = findNearest(bird.x, bird.z, walkers);
            const near = flatDistance(bird.x, bird.z, walker);
            if (near < bird.startleDistance || isRoosting) {
                startFlight(bird, isRoosting ? farAway : walker);
                return;
            }
            if (bird.isHopping) {
                const share = Math.min(
                    1,
                    bird.seconds / proportions.hopSeconds,
                );
                bird.x = bird.fromX + (bird.toX - bird.fromX) * share;
                bird.z = bird.fromZ + (bird.toZ - bird.fromZ) * share;
                bird.y = gladeGroundHeight + Math.sin(share * Math.PI) * 0.08;
                if (share >= 1) {
                    bird.isHopping = false;
                    bird.seconds = 0;
                    bird.nextSeconds = between(bird.random, proportions.hopGap);
                }
                return;
            }
            if (bird.seconds < bird.nextSeconds) return;
            //  A hop near its spot.
            const [spotX, spotZ] = bird.places[bird.flock.spot];
            const angle = bird.random() * Math.PI * 2;
            const wanderX =
                spotX + Math.cos(angle) * proportions.wander - bird.x;
            const wanderZ =
                spotZ + Math.sin(angle) * proportions.wander - bird.z;
            const length = Math.hypot(wanderX, wanderZ) || 1;
            const hop = Math.min(length, proportions.hop);
            bird.fromX = bird.x;
            bird.fromZ = bird.z;
            bird.toX = bird.x + (wanderX / length) * hop;
            bird.toZ = bird.z + (wanderZ / length) * hop;
            bird.row = readBirdRow(wanderX, wanderZ);
            bird.isHopping = true;
            bird.seconds = 0;
            return;
        }
        case BirdState.Flying: {
            const time = bird.seconds;
            bird.x += bird.awayX * proportions.flySpeed * deltaSeconds;
            bird.z += bird.awayZ * proportions.flySpeed * deltaSeconds;
            //  A steep climb off the ground that levels as it goes.
            bird.y +=
                proportions.climb *
                (1.4 - Math.min(1, time)) *
                deltaSeconds *
                2;
            if (bird.y > gladeGroundHeight + proportions.goneHeight) {
                bird.state = BirdState.Away;
                bird.seconds = 0;
                bird.nextSeconds = between(
                    bird.random,
                    proportions.awaySeconds,
                );
            }
            return;
        }
        case BirdState.Away: {
            if (isRoosting || bird.seconds < bird.nextSeconds) return;
            if (!isSpotReady(bird.flock, walkers)) return;
            const [spotX] = bird.places[bird.flock.spot];
            bird.state = BirdState.Landing;
            bird.seconds = 0;
            //  In from the woods' side of the glade, the side it left by.
            const outX = Math.sign(spotX) || 1;
            bird.awayX = outX;
            bird.awayZ = 0;
            bird.isFacingLeft = outX > 0;
            glide(bird);
            return;
        }
        case BirdState.Landing: {
            if (glide(bird) >= 1) {
                bird.state = BirdState.Ground;
                bird.y = gladeGroundHeight;
                bird.row = bird.isFacingLeft ? BirdRow.Left : BirdRow.Right;
                bird.seconds = 0;
                bird.nextSeconds = between(bird.random, proportions.hopGap);
            }
            return;
        }
    }
}

/** The sheet's column a bird on the ground stands at. */
export function readGroundColumn(bird: Bird) {
    const { hopSeconds, peckSeconds } = birdProportions;
    if (bird.isHopping)
        return 2 + Math.min(3, Math.floor((bird.seconds / hopSeconds) * 4));
    //  A peck just before each hop, and one midway through a long wait.
    const toNext = bird.nextSeconds - bird.seconds;
    const isPecking =
        toNext < peckSeconds ||
        Math.abs(bird.seconds - bird.nextSeconds / 2) < peckSeconds / 2;
    return isPecking ? 1 : 0;
}
