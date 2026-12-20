// @vitest-environment node
import { afterAll, expect, it, onTestFinished } from "vitest";
import {
    box,
    castRay,
    Entity,
    type Position,
    cosine,
    createGameWorld,
    InstancedModel,
    type InstancePlacement,
    Landscape,
    mountHeadlessScene,
    registerMap,
    requireAuthority,
    sendPlayerInput,
    sine,
    spawnCharacter,
    stepSeconds,
    TransformTrait,
    type MountedScene,
} from "@spawnite/engine";
import { characters } from "@spawnite/engine/characters";
import { addPlayer, setWorldRole, WorldRole } from "@spawnite/engine/testing";
import { terrainMap } from "@spawnite/schema";
import { Vector3 } from "three";
import valley from "../../src/maps/valley.json";
import { game } from "../../src/game";
import "../../src/models";
import {
    listFallenRuns,
    gatePosts,
    layYards,
    listPalisadeRuns,
    runStretch,
} from "../../src/landmarks/LandmarkYards";
import {
    laterForts,
    placeInYard,
    type WatchFortSite,
} from "../../src/landmarks/sites";

//  The palisade's two widest gaps, walked by the keeper's own capsule: the
//  north fort's widest gap between two runs, and its gap between its
//  gate's left post and the run beside it. From inside the yard and
//  from outside, the keeper walks square into the gap for 5 s, jumping
//  every second, and stays on his side, then walks clear of it.

/** Half a run's length along its own x, the model's 3.04 m at the yard's
 *  stretch. */
const runHalf = (3.04 / 2) * runStretch;

/** Radians round from `from` to `angle`, counterclockwise, 0 to a turn. */
const turnFrom = (from: number, angle: number) =>
    (((angle - from) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);

/** The point between the two run ends of `site`'s widest seam: every pair
 *  of neighbouring runs round the ring, but the ones the gate's gap, the
 *  breach or a fallen run stand between. Each of those leaves out its own
 *  slots alone, two at the gate and one at each other, so a run the layout
 *  drops by mistake, beside an opening or not, leaves a hole this walks. */
function findWidestRunGap(site: WatchFortSite) {
    const bearing = (point: { x: number; z: number }) =>
        Math.atan2(point.z - site.middle.z, point.x - site.middle.x);
    //  Radians between two run slots: the layout's 3 m step round the ring.
    const slot =
        (2 * Math.PI) / Math.floor((2 * Math.PI * site.yardRadius) / 3);
    //  Each opening's bearing and the most it spans, run to run.
    const openings = [
        { at: site.gateBearing, span: 3 * slot },
        { at: site.gateBearing + Math.PI, span: 2 * slot },
        ...listFallenRuns(site).map((run) => ({
            at: bearing(placeInYard(site, run)),
            span: 2 * slot,
        })),
    ];
    const runs = listPalisadeRuns(site)
        .map((run) => ({ run, angle: bearing(run) }))
        .sort((one, other) => one.angle - other.angle);
    let widest = { gap: -Infinity, x: 0, z: 0 };
    for (let index = 0; index < runs.length; index++) {
        const { run, angle } = runs[index];
        const next = runs[(index + 1) % runs.length];
        const span = turnFrom(angle, next.angle);
        const isOpening = openings.some(
            (opening) =>
                turnFrom(angle, opening.at) < span &&
                span < opening.span + slot / 2,
        );
        if (isOpening) continue;
        let nearest = { gap: Infinity, x: 0, z: 0 };
        for (const one of listRunEnds(run))
            for (const other of listRunEnds(next.run)) {
                const gap = Math.hypot(one.x - other.x, one.z - other.z);
                if (gap < nearest.gap)
                    nearest = {
                        gap,
                        x: (one.x + other.x) / 2,
                        z: (one.z + other.z) / 2,
                    };
            }
        if (nearest.gap > widest.gap) widest = nearest;
    }
    return widest;
}

/** A run's two ends on the ground, along its own x. */
function listRunEnds(run: { x: number; z: number; yawRadians: number }) {
    const along = { x: cosine(run.yawRadians), z: -sine(run.yawRadians) };
    return [-1, 1].map((side) => ({
        x: run.x + along.x * runHalf * side,
        z: run.z + along.z * runHalf * side,
    }));
}

/** The point between `site`'s gate post at `right` and the nearest run
 *  end. */
function findPostGap(site: WatchFortSite, right: number) {
    const post = placeInYard(site, { right, ahead: site.yardRadius });
    let nearest = { gap: Infinity, x: 0, z: 0 };
    for (const run of listPalisadeRuns(site)) {
        for (const end of listRunEnds(run)) {
            const gap = Math.hypot(end.x - post.x, end.z - post.z);
            if (gap < nearest.gap)
                nearest = {
                    gap,
                    x: (end.x + post.x) / 2,
                    z: (end.z + post.z) / 2,
                };
        }
    }
    return nearest;
}

/** A flat field the yard stands on, its ground at 0. */
const unregisterField = registerMap("palisade-walk", {
    ...terrainMap,
    size: 96,
    hills: { ...terrainMap.hills, amplitude: 0 },
    regions: {},
    paths: {},
    props: {},
    scatter: Object.fromEntries(
        Object.keys(terrainMap.scatter).map((kind) => [kind, 0]),
    ),
    materials: valley.materials,
    ground: valley.ground,
});
afterAll(unregisterField);

/** `placements` moved by `-shift`, so the gap stands at the field's
 *  middle. */
const shiftAll = (
    placements: readonly InstancePlacement[],
    shift: { x: number; z: number },
) =>
    placements.map((placement) => ({
        ...placement,
        position: [
            placement.position[0] - shift.x,
            placement.position[1],
            placement.position[2] - shift.z,
        ] as [number, number, number],
    }));

/** `site`'s palisade and gate on the flat field with the gap at `gap` at
 *  its middle, and a keeper on the game's characters plugin. */
async function standYard(site: WatchFortSite, gap: { x: number; z: number }) {
    const laid = layYards([site], () => 0);
    const runs = shiftAll(laid.runs, gap);
    const gates = shiftAll(laid.gates, gap);
    //  The gate's own opening shut between its posts' faces, so a keeper
    //  slid along a post leaves by no way but the gap under test.
    const middle = placeInYard(site, { right: 0, ahead: site.yardRadius });
    const aside = placeInYard(site, { right: 1, ahead: site.yardRadius });
    const shut = {
        position: [middle.x - gap.x, 1.5, middle.z - gap.z] as Position,
        yaw: Math.atan2(-(aside.z - middle.z), aside.x - middle.x),
        width: 2 * (gatePosts.across[1] - gatePosts.radius),
    };
    //  A room's world, which steps the keeper on the inputs it is sent.
    const world = createGameWorld(game);
    setWorldRole(world, WorldRole.Room);
    const scene = await mountHeadlessScene(
        () => (
            <Landscape map="palisade-walk">
                <InstancedModel model="watchpost-palisade" instances={runs} />
                <InstancedModel model="watchpost-gate" instances={gates} />
                <Entity
                    position={shut.position}
                    rotation={[0, shut.yaw, 0]}
                    collider={{ shape: box({ size: [shut.width, 3, 0.3] }) }}
                    view={false}
                />
            </Landscape>
        ),
        world,
    );
    onTestFinished(async () => {
        await scene.unmount();
        scene.world.destroy();
    });
    stepSeconds(scene, 0.5);
    return scene;
}

/** The keeper walked square through the field's middle from `from`, 5 s
 *  with a jump each second, then 1.5 s back the way he came: his nearest
 *  approach to the gap, his side of the ring at the end of the push, as
 *  `readSide` reads it, and how far the walk back took him. */
function walkInto(
    scene: MountedScene,
    from: Vector3,
    readSide: (at: Vector3) => number,
    radius: number | undefined,
) {
    const player = addPlayer(scene.world, { name: "Ada" });
    const character = spawnCharacter(requireAuthority(scene.world), player, {
        position: from,
        ...(radius !== undefined && { props: { radius } }),
    });
    const place = () => character.get(TransformTrait)!.position.clone();
    const head = (way: Vector3) => {
        sendPlayerInput(character, characters.inputs.move, { x: 0, y: 1 });
        sendPlayerInput(
            character,
            characters.inputs.heading,
            Math.atan2(-way.x, -way.z),
        );
    };
    const toward = new Vector3(-from.x, 0, -from.z).normalize();
    head(toward);
    let nearest = Infinity;
    for (let second = 0; second < 5; second++) {
        sendPlayerInput(character, characters.inputs.jump, true);
        stepSeconds(scene, 0.1);
        sendPlayerInput(character, characters.inputs.jump, false);
        for (let tick = 0; tick < 9; tick++) {
            stepSeconds(scene, 0.1);
            const at = place();
            nearest = Math.min(nearest, Math.hypot(at.x, at.z));
        }
    }
    const pushed = place();
    const side = readSide(pushed);
    head(toward.clone().negate());
    stepSeconds(scene, 1.5);
    const back = place();
    return {
        nearest,
        side,
        walkedBack: Math.hypot(back.x - pushed.x, back.z - pushed.z),
    };
}

/** Walks the gap at `gap` of `site` from inside and from outside, in the
 *  keeper's capsule or one of `radius`. */
async function walkGap(
    site: WatchFortSite,
    gap: { x: number; z: number },
    radius?: number,
) {
    const outward = new Vector3(
        gap.x - site.middle.x,
        0,
        gap.z - site.middle.z,
    ).normalize();
    for (const start of [-2.5, 2.5]) {
        const scene = await standYard(site, gap);
        //  The field's ground stands at 0, where the yard was laid.
        const ground = castRay(scene.world, {
            from: new Vector3(0, 5, 6),
            direction: new Vector3(0, -1, 0),
            maxDistance: 10,
        });
        expect(5 - (ground?.distance ?? 0)).toBeCloseTo(0, 1);
        const from = outward.clone().multiplyScalar(start).setY(0.2);
        //  Metres past the gap along the way out: a keeper through it
        //  walks on metres past, one held at it stands within a body of
        //  it, or slides along the ring, which bends back by a few
        //  centimetres within a run's length.
        const readSide = (at: Vector3) => at.x * outward.x + at.z * outward.z;
        const walked = walkInto(scene, from, readSide, radius);
        //  He reached the stakes, stayed on his own side, and walked free.
        expect(walked.nearest).toBeLessThan(0.8);
        expect(walked.side * Math.sign(start)).toBeGreaterThan(-0.6);
        expect(walked.walkedBack).toBeGreaterThan(1);
    }
}

const fortNorth = laterForts.find((fort) => fort.id === "fort-north")!;

it("holds the keeper at the north fort's widest gap between two runs, from either side", async () => {
    const gap = findWidestRunGap(fortNorth);
    await walkGap(fortNorth, gap);
    //  Under 0.45 m: a body 0.43 m across and the walk's 0.01 m skin each
    //  side does not pass it either.
    await walkGap(fortNorth, gap, 0.215);
}, 240_000);

it("holds the keeper at the gap between a fort's gate post and its run, from either side", async () => {
    const gap = findPostGap(fortNorth, gatePosts.across[0]);
    await walkGap(fortNorth, gap);
}, 120_000);
