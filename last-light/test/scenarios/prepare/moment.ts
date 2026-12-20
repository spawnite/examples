//  What the profile's two preparations share: a playtest action run by
//  name, as `spawnite play action` runs it, a wait on the world, and the
//  camera turned onto a point. Each acts through the Play tools a creator
//  presses, so no rule of the game is bypassed.
import {
    createQuery,
    readLocalCharacter,
    TransformTrait,
    type Entity,
    type PlayScope,
} from "@spawnite/engine";
import { NightPhase } from "../../../src/night/clock.ts";
import { readNightClockAt } from "../../../src/night/firstDusk.ts";
import { ShadeKind, ShadeTrait } from "../../../src/night/shades.ts";

/** What a preparation reads from the page's scope. */
export type MomentScope = Pick<PlayScope, "world" | "aim">;

type Point = { x: number; y: number; z: number };

/** The page's actions and camera, as its devtools mount them. */
interface PagePlayTools {
    __GAME_PLAYTEST_ACTIONS__?: {
        run: (name: string) => Promise<string | undefined>;
    };
    __GAME_DEVTOOLS__?: {
        getState: () => {
            aimCamera: (look: {
                turnRadians?: number;
                pitchRadians?: number;
            }) => { pitchRadians: number };
        };
    };
}

const page = () => window as unknown as PagePlayTools;

const wait = (milliseconds: number) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds));

/** Runs the playtest action `name` and answers what it said. */
export async function runAction(name: string): Promise<string> {
    const actions = page().__GAME_PLAYTEST_ACTIONS__;
    if (!actions)
        throw new Error(
            "The page lists no playtest actions: the profile mounts the devtools under --prepare.",
        );
    return (await actions.run(name)) ?? name;
}

/** Waits until `read` answers something, polled each quarter second for
 *  `seconds` of the wall's clock, and answers it; throws `why` past that. */
export async function waitFor<Value>(
    read: () => Value | undefined,
    seconds: number,
    why: string,
): Promise<Value> {
    const end = Date.now() + seconds * 1000;
    for (;;) {
        const value = read();
        if (value !== undefined) return value;
        if (Date.now() > end) throw new Error(`${why} within ${seconds} s.`);
        await wait(250);
    }
}

/** The page's own character, once the room has placed it. */
export function waitForCharacter(scope: MomentScope): Promise<Entity> {
    return waitFor(
        () => readLocalCharacter(scope.world) ?? undefined,
        30,
        "The page's character did not arrive",
    );
}

/** Waits until the night stands where the page's character stands, as
 *  its sky reads the hour there: the world's clock or a column of dark,
 *  such as the Pine's event pours. */
export async function waitForNight(
    scope: MomentScope,
    seconds: number,
): Promise<void> {
    await waitFor(
        () => {
            const at = readLocalCharacter(scope.world)?.get(
                TransformTrait,
            )?.position;
            return at &&
                readNightClockAt(scope.world, at.x, at.z)?.phase ===
                    NightPhase.Night
                ? true
                : undefined;
        },
        seconds,
        "The night did not fall where the character stands",
    );
}

const shades = createQuery(ShadeTrait, TransformTrait);

/** Where each creature of a night stands, the watchers left out. */
export function listCreatures({ world }: MomentScope): Point[] {
    return world
        .query(shades)
        .filter((shade) => shade.get(ShadeTrait)?.kind !== ShadeKind.Watcher)
        .flatMap((shade) => {
            const position = shade.get(TransformTrait)?.position;
            return position
                ? [{ x: position.x, y: position.y, z: position.z }]
                : [];
        });
}

/** The middle of `points` on the ground. */
export function findMiddle(points: readonly Point[]): Point {
    const sum = points.reduce(
        (total, { x, y, z }) => ({
            x: total.x + x,
            y: total.y + y,
            z: total.z + z,
        }),
        { x: 0, y: 0, z: 0 },
    );
    return {
        x: sum.x / points.length,
        y: sum.y / points.length,
        z: sum.z / points.length,
    };
}

const wrapAngle = (angle: number) =>
    ((((angle + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;

/** Turns the camera so its crosshair's line meets `point`, `rise` metres
 *  over it, as a player turns the mouse. */
export async function faceToward(
    { aim }: MomentScope,
    point: Point,
    rise = 1,
): Promise<void> {
    const devtools = page().__GAME_DEVTOOLS__?.getState();
    if (!devtools) throw new Error("The page mounts no devtools.");
    //  The camera's ray moves on the frame after a turn: three tries.
    for (let round = 0; round < 3; round++) {
        await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
        const { origin, direction } = aim().crosshair;
        const yaw = Math.atan2(-direction[0], -direction[2]);
        const pitch = Math.atan2(
            direction[1],
            Math.hypot(direction[0], direction[2]),
        );
        const [x, y, z] = [
            point.x - origin[0],
            point.y + rise - origin[1],
            point.z - origin[2],
        ];
        const now = devtools.aimCamera({ turnRadians: 0 });
        devtools.aimCamera({
            turnRadians: wrapAngle(Math.atan2(-x, -z) - yaw),
            pitchRadians:
                now.pitchRadians + (Math.atan2(y, Math.hypot(x, z)) - pitch),
        });
    }
}
