import { useFrame } from "@react-three/fiber";
import { critterBird } from "@spawnite/assets/sprites";
import {
    definePixelTexture,
    readTrait,
    TransformTrait,
    useCharacter,
    useLookDaylight,
    usePixelTexture,
    Views,
} from "@spawnite/engine";
import { useEffect, useMemo, useRef } from "react";
import {
    BufferAttribute,
    BufferGeometry,
    CircleGeometry,
    DoubleSide,
    Matrix4,
    MeshLambertMaterial,
    Vector3,
    type Camera,
    type InstancedMesh,
    type Texture,
} from "three";
import {
    AreaParticles,
    ParticleAreaEffect,
} from "../kits/diorama-village/objects/particleArea";
import { gladeGroundHeight } from "../maps/gladePlaces";
import {
    between,
    birdProportions,
    BirdState,
    createBirds,
    createRandom,
    farAway,
    flatDistance,
    guideDogPlace,
    moveBird,
    readGroundColumn,
    type Bird,
    type CharacterPlace,
    type Random,
} from "./gladeBirds";
import {
    birdCoats,
    birdFlight,
    butterflyAtlas,
    butterflyFrame,
    butterflyRamps,
    critterPixelsPerMetre,
    flightFrame,
    WingFrame,
} from "./gladeCritterArt";

//  The glade's small life, drawn on the page alone: nothing a player
//  presses, nothing that blocks a step, nothing a save keeps. Unity and
//  Godot place such ambient creatures as particle systems or scene-local
//  scripts with no gameplay object behind them, and Stardew Valley's
//  butterflies and birds are its map's critters, outside its characters.
//  ponytail: drawn on meshes of their own because the engine's `Sprite`
//  draws only the entity it sits in; a sprite with no entity would retire
//  the frame and UV code below.

/** Where the glade's critters live and how they move. */
const gladeCritterProportions = {
    /** The meadow's flower patches in glade.json, each a home a few
     *  butterflies flutter round, and how many: the patch by the wake
     *  point holds the most, so a new player meets them first. */
    flowerPatches: [
        { centre: [-4.5, 5.5], count: 3 },
        { centre: [6, 5], count: 2 },
        { centre: [6, 1.5], count: 2 },
        { centre: [-5.5, -4.5], count: 2 },
        { centre: [0.5, -2.5], count: 1 },
    ],
    butterfly: {
        /** Metres across the card, wingspan and all, as Stardew Valley's
         *  stand a quarter of the farmer's height. */
        size: butterflyFrame / critterPixelsPerMetre,
        /** How far from its patch's middle it strays. */
        range: 2.4,
        /** Metres over the grass it flies between, and where it rests. */
        flyHeight: [0.35, 1.3],
        restHeight: 0.22,
        /** Its drift a second. */
        speed: 0.85,
        /** Wing beats a second in flight and at rest. */
        flapHertz: 5,
        restFlapHertz: 0.7,
        /** The share of arrivals it rests on a flower, and how long. */
        restShare: 0.35,
        restSeconds: [2, 5],
        /** It lifts off a flower as the character comes this near. */
        shyDistance: 1.4,
        /** Its bob and weave as it flutters. */
        bob: 0.09,
        weave: 0.12,
    },
    /** Fireflies from dusk over the glade's grass, the kit's preset. */
    fireflies: { size: [22, 18], height: 2.2, density: 0.7 },
    /** The share of the day's light under which a butterfly leaves for
     *  the night, the first of them at the top of the range. */
    butterflyDusk: [0.25, 0.6],
    /** Under this share of the day's light the birds roost. */
    birdDusk: 0.35,
} as const;

/** The kit's bird sheet: 6 frames by 4 rows of 32 texels a coat, the
 *  brown coat first. Rows face down, left, right and up; columns stand,
 *  peck, then the hop's four. */
const birdSheet = definePixelTexture({
    name: "glade-bird",
    map: critterBird,
});
const birdCell = 32;
const birdSheetRows = 4;
const birdSheetSize = {
    width: birdCell * 6,
    height: birdCell * birdSheetRows * 6,
};
/** The sheet's bird stands on its 30th row of 32. */
const birdFeet = 2.5 / critterPixelsPerMetre;

/** One cell of an atlas, its rows counted down from the image's top. */
interface AtlasCell {
    atlas: { width: number; height: number };
    x: number;
    y: number;
    width: number;
    height: number;
}

/** One critter's card this frame: its middle, its size in metres and the
 *  cell it shows. */
interface CritterCard {
    x: number;
    y: number;
    z: number;
    width: number;
    height: number;
    cell: AtlasCell;
    /** Its turn toward the camera's side, in radians.
     *  @defaultValue `0` */
    roll?: number;
    /** Shows its cell left to right reversed.
     *  @defaultValue `false` */
    isMirrored?: boolean;
}

const cardCorners = [
    [-0.5, 0.5],
    [0.5, 0.5],
    [-0.5, -0.5],
    [0.5, -0.5],
] as const;
const cardRight = new Vector3();
const cardUp = new Vector3();
const cardNormal = new Vector3();

/** Up to `count` cards in one geometry, so a kind of critter is one draw
 *  however many there are. `draw` lays this frame's cards, each turned to
 *  the camera. */
function createCardBatch(count: number) {
    const geometry = new BufferGeometry();
    const position = new BufferAttribute(new Float32Array(count * 12), 3);
    const normal = new BufferAttribute(new Float32Array(count * 12), 3);
    const uv = new BufferAttribute(new Float32Array(count * 8), 2);
    geometry.setAttribute("position", position);
    geometry.setAttribute("normal", normal);
    geometry.setAttribute("uv", uv);
    geometry.setIndex(
        Array.from({ length: count }, (_, card) =>
            [0, 2, 1, 2, 3, 1].map((corner) => card * 4 + corner),
        ).flat(),
    );
    geometry.setDrawRange(0, 0);
    const draw = (cards: readonly CritterCard[], camera: Camera) => {
        geometry.setDrawRange(0, cards.length * 6);
        if (cards.length === 0) return;
        cardNormal.set(0, 0, 1).applyQuaternion(camera.quaternion);
        cards.forEach((card, index) => {
            const { cell, roll = 0, isMirrored = false } = card;
            const cosine = Math.cos(roll);
            const sine = Math.sin(roll);
            cardRight.set(cosine, sine, 0).applyQuaternion(camera.quaternion);
            cardUp.set(-sine, cosine, 0).applyQuaternion(camera.quaternion);
            cardCorners.forEach(([across, up], corner) => {
                const vertex = index * 4 + corner;
                const right = across * card.width;
                const top = up * card.height;
                position.setXYZ(
                    vertex,
                    card.x + cardRight.x * right + cardUp.x * top,
                    card.y + cardRight.y * right + cardUp.y * top,
                    card.z + cardRight.z * right + cardUp.z * top,
                );
                normal.setXYZ(vertex, cardNormal.x, cardNormal.y, cardNormal.z);
                const share = isMirrored ? 0.5 - across : 0.5 + across;
                uv.setXY(
                    vertex,
                    (cell.x + share * cell.width) / cell.atlas.width,
                    1 - (cell.y + (0.5 - up) * cell.height) / cell.atlas.height,
                );
            });
        });
        position.needsUpdate = true;
        normal.needsUpdate = true;
        uv.needsUpdate = true;
    };
    return { geometry, draw };
}

//  A butterfly's pale wings grey in the grass's shade without more of
//  their own light than a bird's brown takes.
const butterflyGlow = 0.5;
const birdGlow = 0.3;

/** A material for a critter's card: lit by the scene, cut out, and a
 *  little self-lit, as the kit's feathers are, so a small card reads on
 *  the grass at dusk. */
export function createCardMaterial(map: Texture, glow: number) {
    return new MeshLambertMaterial({
        map,
        alphaTest: 0.5,
        side: DoubleSide,
        emissive: 0xffffff,
        emissiveMap: map,
        emissiveIntensity: glow,
    });
}

/** A guide card's place in the see-through draws: after the ground's
 *  marks and the guide's ring, up to 4, which would otherwise cross it,
 *  and before the light trail, the wind and the swings' effects, from 8. */
export const guideCardRenderOrder = 5;

/** The card of the guide dog and its snap butterfly, which stand by the
 *  farmer: it draws after the solids and writes no depth, so it is no cover
 *  for the farmer's silhouette, and a farmer before it still hides it. A
 *  batch's cards keep their depth, which sorts the batch. */
export function createGuideCardMaterial(map: Texture, glow: number) {
    return Object.assign(createCardMaterial(map, glow), {
        transparent: true,
        depthWrite: false,
    });
}

function useCharacterPlace() {
    const character = useCharacter();
    const place = useRef<CharacterPlace>({ ...farAway });
    return () => {
        const at = character
            ? readTrait(character, TransformTrait)?.position
            : undefined;
        place.current.x = at?.x ?? farAway.x;
        place.current.z = at?.z ?? farAway.z;
        return place.current;
    };
}

//  The light is the look's own night share turned round, the share the
//  kit's fireflies rise on, so the butterflies leave, the birds roost
//  and the fireflies come out on one dusk. A daylight record the sky has
//  not written yet, as while a map loads, reads a night share of 0, so a
//  critter mounted then takes it for day rather than flying off. The
//  critters still wait a few frames before their first read, so one
//  mounted at night starts out of sight. Frames, not seconds: a held
//  world draws two frames a second.
const lightSettleFrames = 3;

/** The day's light, 0 at night to 1 by day, or undefined for a new
 *  mount's first frames. */
function useSettledLight() {
    const daylight = useLookDaylight();
    const frames = useRef(0);
    return () => {
        frames.current += 1;
        return frames.current <= lightSettleFrames
            ? undefined
            : 1 - daylight.nightShare;
    };
}

/** A butterfly's flight and rest. */
interface Butterfly {
    random: Random;
    kind: number;
    homeX: number;
    homeZ: number;
    x: number;
    y: number;
    z: number;
    targetX: number;
    targetY: number;
    targetZ: number;
    isLanding: boolean;
    restSeconds: number;
    seconds: number;
    /** The day's light under which it leaves for the night. */
    dusk: number;
    /** Gone up into the crowns for the night. */
    isAway: boolean;
}

function pickButterflyTarget(butterfly: Butterfly, place: CharacterPlace) {
    const { range, flyHeight, restHeight, restShare, shyDistance } =
        gladeCritterProportions.butterfly;
    const { random } = butterfly;
    const angle = random() * Math.PI * 2;
    const reach = Math.sqrt(random()) * range;
    let x = butterfly.homeX + Math.cos(angle) * reach;
    let z = butterfly.homeZ + Math.sin(angle) * reach;
    //  Never toward the character's feet.
    if (flatDistance(x, z, place) < shyDistance * 1.5) {
        x = butterfly.x * 2 - x;
        z = butterfly.z * 2 - z;
    }
    butterfly.isLanding = random() < restShare;
    butterfly.targetX = x;
    butterfly.targetZ = z;
    butterfly.targetY =
        gladeGroundHeight +
        (butterfly.isLanding ? restHeight : between(random, flyHeight));
}

function createButterflies() {
    const { flowerPatches, butterflyDusk } = gladeCritterProportions;
    const butterflies: Butterfly[] = [];
    const total = flowerPatches.reduce((sum, patch) => sum + patch.count, 0);
    for (const { centre, count } of flowerPatches)
        for (let index = 0; index < count; index += 1) {
            const order = butterflies.length;
            const random = createRandom(order * 7919 + 17);
            const butterfly: Butterfly = {
                random,
                kind: order % butterflyRamps.length,
                homeX: centre[0],
                homeZ: centre[1],
                x: centre[0] + (random() - 0.5) * 2,
                y: gladeGroundHeight + 0.6,
                z: centre[1] + (random() - 0.5) * 2,
                targetX: 0,
                targetY: 0,
                targetZ: 0,
                isLanding: false,
                restSeconds: 0,
                seconds: random() * 10,
                dusk:
                    butterflyDusk[0] +
                    ((butterflyDusk[1] - butterflyDusk[0]) * order) / total,
                isAway: false,
            };
            pickButterflyTarget(butterfly, farAway);
            butterflies.push(butterfly);
        }
    return butterflies;
}

/** The frame a beat stands at: open, half, closed, half. */
const beatFrames = [
    WingFrame.Open,
    WingFrame.Half,
    WingFrame.Closed,
    WingFrame.Half,
] as const;

function moveButterfly(
    butterfly: Butterfly,
    deltaSeconds: number,
    place: CharacterPlace,
    light: number,
) {
    const { speed, shyDistance, restSeconds, bob, weave } =
        gladeCritterProportions.butterfly;
    butterfly.seconds += deltaSeconds;
    const wasAway = butterfly.isAway;
    butterfly.isAway = light < butterfly.dusk;
    if (butterfly.isAway) {
        //  Up into the crowns for the night.
        butterfly.restSeconds = 0;
        butterfly.targetX = butterfly.homeX;
        butterfly.targetZ = butterfly.homeZ;
        butterfly.targetY = gladeGroundHeight + 9;
    } else if (wasAway) {
        //  Back down at dawn from where it went.
        pickButterflyTarget(butterfly, place);
    }
    if (butterfly.restSeconds > 0) {
        butterfly.restSeconds -= deltaSeconds;
        if (flatDistance(butterfly.x, butterfly.z, place) < shyDistance)
            butterfly.restSeconds = 0;
        if (butterfly.restSeconds <= 0) pickButterflyTarget(butterfly, place);
        return;
    }
    const toX = butterfly.targetX - butterfly.x;
    const toY = butterfly.targetY - butterfly.y;
    const toZ = butterfly.targetZ - butterfly.z;
    const distance = Math.hypot(toX, toY, toZ);
    if (distance < 0.08) {
        if (butterfly.isAway) return;
        if (butterfly.isLanding)
            butterfly.restSeconds = between(butterfly.random, restSeconds);
        else pickButterflyTarget(butterfly, place);
        return;
    }
    const step = Math.min(distance, speed * deltaSeconds) / distance;
    //  A butterfly never flies straight: it weaves across its line and
    //  bobs on each beat.
    const time = butterfly.seconds;
    const across = Math.sin(time * 2.3 + butterfly.kind) * weave;
    butterfly.x += toX * step + -toZ * step * across * 4;
    butterfly.z += toZ * step + toX * step * across * 4;
    butterfly.y += toY * step + Math.sin(time * 11) * bob * deltaSeconds * 6;
}

function readButterflyFrame(butterfly: Butterfly) {
    const { flapHertz, restFlapHertz } = gladeCritterProportions.butterfly;
    if (butterfly.restSeconds > 0)
        //  At rest it opens and folds its wings slowly.
        return Math.sin(butterfly.seconds * restFlapHertz * Math.PI * 2) > -0.2
            ? WingFrame.Open
            : WingFrame.Closed;
    return beatFrames[Math.floor(butterfly.seconds * flapHertz * 4) % 4];
}

const butterflyAtlasSize = {
    width: butterflyFrame * 3,
    height: butterflyFrame * butterflyRamps.length,
};

function Butterflies() {
    const { map } = usePixelTexture(butterflyAtlas);
    const material = useMemo(
        () => createCardMaterial(map, butterflyGlow),
        [map],
    );
    const butterflies = useMemo(() => createButterflies(), []);
    const { size } = gladeCritterProportions.butterfly;
    const batch = useMemo(
        () => createCardBatch(butterflies.length),
        [butterflies],
    );
    useEffect(() => () => material.dispose(), [material]);
    useEffect(() => () => batch.geometry.dispose(), [batch]);
    const readPlace = useCharacterPlace();
    const readLight = useSettledLight();
    const isPlaced = useRef(false);
    useFrame(({ camera }, deltaSeconds) => {
        const place = readPlace();
        const light = readLight();
        if (light === undefined) return;
        //  A long frame, such as a tab come back, steps no butterfly far.
        const step = Math.min(deltaSeconds, 0.1);
        const cards: CritterCard[] = [];
        for (const butterfly of butterflies) {
            //  Mounted at night, a butterfly starts up among the crowns.
            if (!isPlaced.current && light < butterfly.dusk) {
                butterfly.isAway = true;
                butterfly.y = gladeGroundHeight + 9;
            }
            moveButterfly(butterfly, step, place, light);
            if (butterfly.isAway && butterfly.y >= gladeGroundHeight + 7)
                continue;
            cards.push({
                x: butterfly.x,
                y: butterfly.y,
                z: butterfly.z,
                width: size,
                height: size,
                //  It banks a little into its weave.
                roll: Math.sin(butterfly.seconds * 2.3) * 0.25,
                cell: {
                    atlas: butterflyAtlasSize,
                    x: readButterflyFrame(butterfly) * butterflyFrame,
                    y: butterfly.kind * butterflyFrame,
                    width: butterflyFrame,
                    height: butterflyFrame,
                },
            });
        }
        batch.draw(cards, camera);
        isPlaced.current = true;
    });
    return (
        <mesh
            geometry={batch.geometry}
            material={material}
            frustumCulled={false}
        />
    );
}

const flightAtlasSize = {
    width: flightFrame.width * 2,
    height: flightFrame.height * birdCoats.length,
};

/** The card of a bird standing, pecking or hopping. */
function readGroundCard(bird: Bird, size: number): CritterCard {
    const { scale } = birdProportions;
    const { sheetRow } = birdCoats[bird.coat];
    return {
        x: bird.x,
        y: bird.y + size / 2 - birdFeet * scale,
        z: bird.z,
        width: size,
        height: size,
        cell: {
            atlas: birdSheetSize,
            x: readGroundColumn(bird) * birdCell,
            y: (sheetRow * birdSheetRows + bird.row) * birdCell,
            width: birdCell,
            height: birdCell,
        },
    };
}

/** The card of a bird taking off or gliding in. */
function readFlightCard(bird: Bird): CritterCard {
    const { scale, landSeconds, flapHertz } = birdProportions;
    //  It glides the last of a landing with its wings up.
    const isGliding =
        bird.state === BirdState.Landing && bird.seconds > landSeconds * 0.7;
    const beat = isGliding ? 0 : Math.floor(bird.seconds * flapHertz * 2) % 2;
    return {
        x: bird.x,
        y: bird.y + 0.12 * scale,
        z: bird.z,
        width: (flightFrame.width / critterPixelsPerMetre) * scale,
        height: (flightFrame.height / critterPixelsPerMetre) * scale,
        isMirrored: bird.isFacingLeft,
        cell: {
            atlas: flightAtlasSize,
            x: beat * flightFrame.width,
            y: bird.coat * flightFrame.height,
            ...flightFrame,
        },
    };
}

/** A standing bird's shadow, flat on the ground. */
const shadowGeometry = new CircleGeometry(
    0.09 * birdProportions.scale,
    10,
).rotateX(-Math.PI / 2);
const shadowMatrix = new Matrix4();

function Birds() {
    const { map: sheetMap } = usePixelTexture(birdSheet);
    const { map: flightMap } = usePixelTexture(birdFlight);
    const sheetMaterial = useMemo(
        () => createCardMaterial(sheetMap, birdGlow),
        [sheetMap],
    );
    const flightMaterial = useMemo(
        () => createCardMaterial(flightMap, birdGlow),
        [flightMap],
    );
    useEffect(() => () => sheetMaterial.dispose(), [sheetMaterial]);
    useEffect(() => () => flightMaterial.dispose(), [flightMaterial]);
    const birds = useMemo(() => createBirds(), []);
    const { scale } = birdProportions;
    const size = (birdCell / critterPixelsPerMetre) * scale;
    const { ground, flight } = useMemo(
        () => ({
            ground: createCardBatch(birds.length),
            flight: createCardBatch(birds.length),
        }),
        [birds],
    );
    useEffect(
        () => () => {
            ground.geometry.dispose();
            flight.geometry.dispose();
        },
        [ground, flight],
    );
    const shadows = useRef<InstancedMesh>(null);
    const readPlace = useCharacterPlace();
    const readLight = useSettledLight();
    const isPlaced = useRef(false);
    useFrame(({ camera }, deltaSeconds) => {
        const walkers = [readPlace(), guideDogPlace];
        const light = readLight();
        if (light === undefined || !shadows.current) return;
        const isRoosting = light < gladeCritterProportions.birdDusk;
        const step = Math.min(deltaSeconds, 0.1);
        const standing: CritterCard[] = [];
        const flying: CritterCard[] = [];
        for (const bird of birds) {
            //  Mounted at night, a bird starts roosting out of sight.
            if (!isPlaced.current && isRoosting) {
                bird.state = BirdState.Away;
                bird.seconds = 0;
            }
            moveBird(bird, step, walkers, isRoosting);
            if (bird.state === BirdState.Ground) {
                shadowMatrix.makeTranslation(
                    bird.x,
                    gladeGroundHeight + 0.02,
                    bird.z,
                );
                shadows.current.setMatrixAt(standing.length, shadowMatrix);
                standing.push(readGroundCard(bird, size));
            } else if (bird.state !== BirdState.Away)
                flying.push(readFlightCard(bird));
        }
        ground.draw(standing, camera);
        flight.draw(flying, camera);
        shadows.current.count = standing.length;
        shadows.current.instanceMatrix.needsUpdate = true;
        isPlaced.current = true;
    });
    return (
        <>
            <mesh
                geometry={ground.geometry}
                material={sheetMaterial}
                frustumCulled={false}
            />
            <mesh
                geometry={flight.geometry}
                material={flightMaterial}
                frustumCulled={false}
            />
            <instancedMesh
                ref={shadows}
                args={[shadowGeometry, undefined, birds.length]}
                count={0}
                frustumCulled={false}
            >
                <meshBasicMaterial
                    color="#1a1410"
                    transparent
                    opacity={0.3}
                    depthWrite={false}
                />
            </instancedMesh>
        </>
    );
}

/** The glade's butterflies by day, its birds on the grass and its
 *  fireflies from dusk. */
export function GladeCritters() {
    const { fireflies } = gladeCritterProportions;
    return (
        <>
            <Views>
                <Butterflies />
                <Birds />
                <group position-y={gladeGroundHeight}>
                    <AreaParticles
                        size={fireflies.size}
                        effect={ParticleAreaEffect.Fireflies}
                        height={fireflies.height}
                        density={fireflies.density}
                    />
                </group>
            </Views>
        </>
    );
}
