import { cosine, sine } from "@spawnite/engine/core";
import { Color, MathUtils, Matrix4, Vector3, type Camera } from "three";
import { readTrailFade } from "./boostTrail";
import { apexGt } from "./carSkins";
import { atlasTiles } from "./skinAtlas";
import {
    EffectBatch,
    writeRibbon,
    writeStreak,
    type RibbonPoint,
} from "../effects/effectBatch";
import {
    gravity,
    tideWater,
    apexHeat,
    type SkinFrame,
    type SkinCar,
    readGround,
    readWheelContact,
    readHash,
    readPatch,
    writeThrown,
    root,
    forEachRun,
    headMetres,
} from "./skinTrails";

//  Scratch, written in place.
const place = new Vector3();
const velocity = new Vector3();
const tail = new Vector3();
const across = new Vector3();
const flat = new Vector3();
const ink = new Color();
const local = new Vector3();
const radial = new Vector3();
const binormal = new Vector3();

/** The wet look of the sand under the car at `share` of its life,
 *  `fromHead` metres back from its newest point. */
export function drawTide(
    batch: EffectBatch,
    camera: Camera,
    car: SkinCar,
    frame: SkinFrame,
    isLow: boolean,
) {
    const { inks, wet, edge } = tideWater;
    const shown = car.water * readGround(frame.wheels);
    const track = frame.wheels[0].distanceTo(frame.wheels[1]);
    //  The wet sand, darker than the dry, its sheen moving over it, its
    //  edges worn by the foam's pattern, and its head soft under the car.
    forEachRun(
        car.wet,
        wet.lifeSeconds,
        isLow,
        (share, at, fromHead) => ({
            at,
            width: track + 2 * (wet.beside + (wet.spread - wet.beside) * share),
            color: frame.isOnStudioFloor ? inks.lacquer : inks.wet,
            alpha:
                0.8 *
                readTrailFade(camera.position.distanceToSquared(at)) *
                (1 - share) *
                Math.sqrt(1 - share) *
                MathUtils.smoothstep(fromHead, 0, headMetres.wet),
            u: 0,
            wear: 0.05 + 0.6 * share + 0.25 * readPatch(at),
            glint: [1 - share, frame.seconds * 0.21, frame.seconds * 0.13],
        }),
        (points) =>
            writeRibbon(batch, null, points, {
                tile: atlasTiles.foam,
                patternTile: tideWater.wetTile,
                columns: [
                    { at: -1, cover: 0, wear: 0.4 },
                    { at: -0.7, cover: 1, wear: 0.25 },
                    { at: 0.7, cover: 1, wear: 0.25 },
                    { at: 1, cover: 0, wear: 0.4 },
                ],
            }),
    );
    //  White foam along both edges, widening then thinning to nothing.
    for (const path of car.edges)
        forEachRun(
            path,
            edge.lifeSeconds,
            isLow,
            (share, at, fromHead) => ({
                at,
                width:
                    edge.width *
                    (0.35 + 0.65 * Math.min(share * 2.5, 1)) *
                    (1 - share * share * share) *
                    (0.6 + 0.4 * sine(at.x * 3.7 + at.z * 2.9)),
                color: inks.foam,
                alpha:
                    0.95 *
                    readTrailFade(camera.position.distanceToSquared(at)) *
                    (1 - share) *
                    MathUtils.smoothstep(fromHead, 0, headMetres.foam),
                u: 0,
                wear: 0.45 + 0.4 * share + 0.2 * readPatch(at),
            }),
            (points) =>
                writeRibbon(batch, null, points, {
                    tile: atlasTiles.foam,
                    patternTile: tideWater.edgeTile,
                    columns: [
                        { at: -1, cover: 0.2, wear: 0.3 },
                        { at: 0, cover: 1, wear: 0 },
                        { at: 1, cover: 0.2, wear: 0.3 },
                    ],
                }),
        );
    if (frame.body?.visible === false) return;
    if (shown > 0) drawCurls(batch, camera, frame, shown, isLow);
    if (frame.stream && frame.boost > 0) drawMist(batch, camera, frame, isLow);
}

/** The curl of water off each rear wheel: sheets of broken water
 *  thrown out and up, white over a sea green body, and the droplets
 *  thrown with them. */
function drawCurls(
    batch: EffectBatch,
    camera: Camera,
    frame: SkinFrame,
    shown: number,
    isLow: boolean,
) {
    const { sheets, inks } = tideWater;
    const reach = 0.55 + 0.45 * shown;
    const sweep = Math.min(frame.speed * tideWater.sweep, tideWater.mostSweep);
    for (const [index, wheel] of frame.wheels.entries()) {
        const side = index === 0 ? -1 : 1;
        root.copy(wheel)
            .addScaledVector(frame.back, 0.06)
            .addScaledVector(frame.up, -0.04);
        for (const [sheetIndex, sheet] of sheets.entries()) {
            // The inner sheet sets the length and the outer one the height.
            if (isLow && sheetIndex === 1) continue;
            const sheetPoints = isLow
                ? sheetIndex === 2
                    ? 8
                    : 5
                : tideWater.sheetPoints;
            //  Each wheel's throw wanders on its own clock.
            const salt = index * 3.1 + sheetIndex * 1.7;
            const wander =
                sheet.wander * sine(frame.seconds * (5.3 + sheetIndex) + salt);
            const up = sheet.up * reach * (1 + 0.3 * wander);
            const landing = (2 * up) / gravity;
            const points: RibbonPoint[] = [];
            for (let step = 0; step <= sheetPoints; step++) {
                const share = step / sheetPoints;
                const age = share * landing * 0.97;
                writeThrown(place, velocity, frame, {
                    root,
                    side,
                    out: sheet.out * reach * (1 - 0.25 * wander),
                    up,
                    // The outer splash stays beside the fender even
                    // when the two lower sheets stream out behind it.
                    back: sheet.back + sweep * sheet.sweep,
                    age,
                });
                //  Its edge breaks up along it and over time.
                const broken =
                    0.6 +
                    0.4 *
                        sine(share * 17 + frame.seconds * 9 + salt) *
                        sine(share * 7.3 - frame.seconds * 5.1 + salt);
                ink.copy(inks.sea).lerp(
                    inks.foam,
                    MathUtils.smoothstep(share, 0.07, 0.48),
                );
                points.push({
                    at: place.clone(),
                    width:
                        sheet.width *
                        (0.32 + 0.68 * Math.sqrt(share)) *
                        (0.45 + 0.85 * broken),
                    color: ink.clone(),
                    alpha:
                        0.9 *
                        shown *
                        broken *
                        MathUtils.smoothstep(share, 0, 0.1) *
                        (1 - MathUtils.smoothstep(share, 0.62, 1)),
                    u:
                        share * 1.4 -
                        frame.seconds * 2.4 +
                        sheetIndex * 0.37 +
                        index * 0.21,
                    wear: 0.34 + 0.6 * share + 0.28 * (1 - broken),
                    glint: [
                        0.9 * (1 - share),
                        frame.seconds * 0.9,
                        0.3 * sheetIndex,
                    ],
                });
            }
            writeRibbon(batch, camera, points, {
                tile: atlasTiles.foam,
                patternTile: 0,
                vScale: 0.55,
                columns: [
                    { at: -1, cover: 0.1, wear: 0.35 },
                    { at: 0, cover: 1, wear: 0 },
                    { at: 1, cover: 0.1, wear: 0.35 },
                ],
            });
        }
        drawDrops(batch, camera, frame, {
            isLow,
            side,
            salt: index,
            reach,
            shown,
            sweep,
        });
    }
}

// Only reach, drift and age change in flight. Every wheel reuses
// the same throw on each droplet's next cycle.
const wheelDrops = [0, 1].map((salt) =>
    Array.from({ length: tideWater.drops }, (_, drop) => ({
        life: MathUtils.lerp(
            tideWater.dropSeconds.least,
            tideWater.dropSeconds.most,
            readHash(drop, salt + 1),
        ),
        phase: readHash(drop, salt + 7),
        out: MathUtils.lerp(0.6, 1.7, readHash(drop, salt + 3)),
        up: MathUtils.lerp(1.6, 3.2, readHash(drop, salt + 4)),
        back: MathUtils.lerp(0.15, 0.9, readHash(drop, salt + 5)),
        drift: readHash(drop, salt + 6),
    })),
);

/** A wheel's droplets: each thrown on its own cycle, so the spray never
 *  repeats in step, stretched along its flight. */
function drawDrops(
    batch: EffectBatch,
    camera: Camera,
    frame: SkinFrame,
    {
        isLow,
        side,
        salt,
        reach,
        shown,
        sweep,
    }: {
        isLow: boolean;
        side: number;
        salt: number;
        reach: number;
        shown: number;
        sweep: number;
    },
) {
    const { dropStretch, dropWidth, inks } = tideWater;
    const drops = wheelDrops[salt];
    if (!drops) return;
    for (let drop = 0; drop < drops.length; drop += isLow ? 6 : 1) {
        const cycle = drops[drop];
        if (!cycle) continue;
        const { life, phase } = cycle;
        const age = ((((frame.seconds / life + phase) % 1) + 1) % 1) * life;
        const rise = writeThrown(place, velocity, frame, {
            root,
            side,
            out: reach * cycle.out,
            up: reach * cycle.up,
            back: cycle.back + sweep * cycle.drift,
            age,
        });
        if (rise < -0.02) continue;
        tail.copy(place).addScaledVector(velocity, -dropStretch);
        writeStreak(batch, camera, {
            from: tail,
            to: place,
            width: dropWidth,
            color: inks.drop,
            alpha: shown * (1 - (age / life) * (age / life)),
        });
    }
}

/** Mist off Night Tide's jet: fine water blown out from its stream,
 *  stretched along its drift. */
function drawMist(
    batch: EffectBatch,
    camera: Camera,
    frame: SkinFrame,
    isLow: boolean,
) {
    const { stream } = frame;
    if (!stream) return;
    const { mist, airMist, airMistSeconds, puffWidth, inks } = tideWater;
    const air = 1 - readGround(frame.wheels);
    const count = air > 0 ? mist + airMist : mist;
    across.crossVectors(stream.way, frame.up);
    if (across.lengthSq() < 1e-8) across.copy(frame.right);
    across.normalize();
    binormal.crossVectors(stream.way, across).normalize();
    for (let index = 0; index < count; index += isLow ? 2 : 1) {
        // Changing a cycle's length as the wheels rise would rephase
        // every drop against the entire match clock on each frame.
        const isAirMist = index >= mist;
        const mistSeconds = isAirMist ? airMistSeconds : tideWater.mistSeconds;
        // Spread the puffs over their cycle so a clump never clears
        // at once, leaving the driver with just the jet.
        const phase = isAirMist
            ? (index - mist + readHash(index, 11)) / airMist
            : readHash(index, 11);
        const age =
            ((((frame.seconds / mistSeconds + phase) % 1) + 1) % 1) *
            mistSeconds;
        const turn = Math.PI * 2 * readHash(index, 13);
        radial
            .copy(across)
            .multiplyScalar(cosine(turn))
            .addScaledVector(binormal, sine(turn));
        const isDrop = index % 3 === 0;
        const isPuff = !isDrop && isAirMist;
        const life = 1 - age / mistSeconds;
        //  A puff leaves near the nozzle and billows out round the jet,
        //  so the chase camera sees it beside the car's tail.
        const along =
            stream.length *
            MathUtils.lerp(0.05, isPuff ? 0.2 : 1, readHash(index, 17));
        const drift = isPuff ? 0.42 : 1.6;
        const spread = 0.5 + (isPuff ? 0.8 : 1.4) * air;
        place
            .copy(stream.at)
            .addScaledVector(stream.way, along + drift * age)
            .addScaledVector(radial, 0.03 + spread * age);
        //  In the air its drops fall away behind it, and its puffs hang.
        const fall = gravity * age * air * (isPuff ? 0.25 : 1);
        place.y -= 0.5 * fall * age;
        const width = isPuff
            ? MathUtils.lerp(0.16, puffWidth, age / mistSeconds)
            : MathUtils.lerp(0.045, isDrop ? 0.04 : 0.085, air);
        if (isPuff) {
            // Face the foam toward the camera. A streak along the jet
            // shrinks to a line when the driver looks down its length.
            local.setFromMatrixColumn(camera.matrixWorld, 1);
            tail.copy(place).addScaledVector(local, -width / 2);
            place.addScaledVector(local, width / 2);
        } else {
            velocity
                .copy(stream.way)
                .multiplyScalar(drift)
                .addScaledVector(radial, spread)
                .addScaledVector(frame.up, -fall);
            tail.copy(place).addScaledVector(velocity, -0.06);
        }
        writeStreak(batch, camera, {
            from: tail,
            to: place,
            width,
            color: isDrop ? inks.drop : inks.mist,
            alpha:
                (isPuff ? 0.74 : 0.5 + 0.3 * air) *
                (isAirMist ? air : 1) *
                MathUtils.smoothstep(age, 0, 0.045) *
                frame.boost *
                life,
            tile: isPuff ? atlasTiles.soft : undefined,
        });
    }
}

/** Predator's heat: the tips, the pools beside the rear tyres, the
 *  ignition's sparks and the two trails. */
export function drawApex(
    batch: EffectBatch,
    paint: EffectBatch,
    camera: Camera,
    car: SkinCar,
    frame: SkinFrame,
    isLow: boolean,
) {
    const sheath = litSheath.copy(apexGt.sheath).multiplyScalar(frame.glow);
    const heat = car.heat * frame.glow;
    // The rig places the camera after the car steps. Read the body's
    // final visibility here, leaving its pools and laid paths on the sand.
    const exits = frame.body?.visible === false ? [] : (frame.exits ?? []);
    if (heat > 0) {
        for (const [index, exit] of exits.entries()) {
            const matrix = exit.node.matrixWorld;
            drawTip(batch, matrix, sheath, heat, isLow);
            // Spill light from the collar inward along the lower valance.
            // Keep it on the car when the chase view crops the trail.
            root.setFromMatrixPosition(matrix).addScaledVector(
                frame.back,
                0.024,
            );
            tail.copy(root).addScaledVector(
                frame.right,
                index === 0 ? 0.16 : -0.16,
            );
            writeStreak(batch, camera, {
                from: tail,
                to: root,
                width: 0.115,
                tile: atlasTiles.soft,
                color: sheath,
                alpha: heat,
            });
        }
        drawPools(batch, frame, heat);
    }
    for (const [index, exit] of exits.entries())
        drawSparks(batch, camera, frame, {
            isLow,
            exit: exit.node.matrixWorld,
            side: index === 0 ? -1 : 1,
            hot: apexHeat.hot,
            sheath,
            salt: index,
        });
    const { trail } = apexGt;
    for (const path of car.trails)
        forEachRun(
            path,
            trail.lifeSeconds,
            isLow,
            (share, at, fromHead) => {
                const spread = MathUtils.smoothstep(
                    fromHead,
                    trail.spreadFrom,
                    trail.spreadTo,
                );
                const remaining = 1 - share;
                return {
                    at,
                    width:
                        MathUtils.lerp(
                            trail.headWidth,
                            trail.mergedWidth,
                            spread,
                        ) *
                        remaining *
                        MathUtils.smoothstep(fromHead, 0, headMetres.trail),
                    color: apexGt.core,
                    alpha:
                        remaining *
                        remaining *
                        readTrailFade(camera.position.distanceToSquared(at)),
                    u: 0.5,
                    wear: 0,
                };
            },
            (points) => {
                // Paint and light share the same plane. Looking along
                // the jets, a billboard would close the gap between them.
                writeRibbon(paint, null, points, jetBands);
                writeRibbon(
                    batch,
                    null,
                    points,
                    isLow ? softTrail : trailColumns,
                );
            },
        );
}

const litSheath = new Color();

// A narrow hot spine with lime shoulders. The edges fade first,
// keeping the hue over sand without a separate smoke ribbon.
const jetBands = {
    tile: atlasTiles.plain,
    patternTile: 0,
    clearRing: true,
    columns: [
        { at: -1, cover: 0, wear: 0, color: apexGt.trail.ink },
        { at: -0.42, cover: 0.94, wear: 0, color: apexGt.trail.ink },
        { at: 0, cover: 1, wear: 0 },
        { at: 0.42, cover: 0.94, wear: 0, color: apexGt.trail.ink },
        { at: 1, cover: 0, wear: 0, color: apexGt.trail.ink },
    ],
} as const;

// At Low, the atlas fades the edges between two vertices. The middle
// of its soft tile has the same peak as the strip's bright centre.
const softTrail = {
    clearRing: true,
    color: apexGt.sheath,
    alphaScale: 0.54,
    tile: atlasTiles.soft,
    patternTile: 0,
    columns: [
        { at: -1, cover: 1, wear: 0 },
        { at: 1, cover: 1, wear: 0 },
    ],
} as const;

/** A trail's columns across: a bright middle, soft edges. */
const trailColumns = {
    clearRing: true,
    color: apexGt.sheath,
    alphaScale: 0.54,
    tile: atlasTiles.plain,
    patternTile: 0,
    columns: [
        { at: -1, cover: 0, wear: 0 },
        { at: 0, cover: 1, wear: 0 },
        { at: 1, cover: 0, wear: 0 },
    ],
} as const;

const tipRim = Array.from({ length: apexHeat.tip.sides + 1 }, (_, step) => {
    const { radius, sides } = apexHeat.tip;
    const turn = (step / sides) * Math.PI * 2;
    return { x: radius * cosine(turn), y: radius * sine(turn) };
});

const lowRim = tipRim.filter((_, step) => step % 2 === 0);
const tipRings = [
    { radius: 0, glow: 1 },
    { radius: 0.52, glow: 0.72 },
    { radius: 1, glow: 0.22 },
];

/** Fill the bore right at the mouth. Its centre stays pale even when
 *  the open plume points straight at the camera. */
function drawTip(
    batch: EffectBatch,
    matrix: Matrix4,
    sheath: Color,
    heat: number,
    isLow: boolean,
) {
    const rim = isLow ? lowRim : tipRim;
    const sides = rim.length - 1;
    batch.room(
        tipRings.length * (sides + 1),
        (tipRings.length - 1) * sides * 6,
    );
    const first = batch.vertices;
    for (const { radius, glow } of tipRings) {
        ink.copy(sheath)
            .lerp(apexGt.core, glow)
            .multiplyScalar(1.35 * glow * heat);
        for (const { x, y } of rim) {
            local
                .set(x * radius, y * radius, apexHeat.tip.front)
                .applyMatrix4(matrix);
            batch.vertex(local, ink, 1, 0, 0, atlasTiles.plain);
        }
    }
    for (let ring = 0; ring < tipRings.length - 1; ring++)
        for (let step = 0; step < sides; step++) {
            const near = first + ring * (sides + 1) + step;
            const far = near + sides + 1;
            batch.quad(near, near + 1, far, far + 1);
        }
}

interface LightPool {
    at: Vector3;
    color: Color;
    size: Pick<typeof apexHeat.pool, "across" | "along">;
}

const sillPool = {
    at: new Vector3(),
    color: new Color(),
    size: tideWater.sill,
};
const exhaustPool = {
    at: new Vector3(),
    color: new Color(),
    size: apexHeat.pool,
};

/** The sill lamps stay lit with the boost off. Each fades with its
 *  own wheel when the car rolls onto one side. */
export function drawSills(batch: EffectBatch, frame: SkinFrame) {
    const { at, color, size: sill } = sillPool;
    if (!writeSandAxes(frame)) return;
    for (const [index, wheel] of frame.wheels.entries()) {
        const contact = readWheelContact(wheel.y);
        if (contact <= 0) continue;
        at.copy(wheel)
            .addScaledVector(flat, -sill.ahead)
            .addScaledVector(across, index === 0 ? sill.inset : -sill.inset)
            .setY(0.02);
        color.copy(sill.light).multiplyScalar(frame.glow * contact);
        writePool(batch, sillPool);
    }
}

/** A lime pool on the sand beside each rear tyre, fading with
 *  the flame and gone as the car leaves the sand. */
function drawPools(batch: EffectBatch, frame: SkinFrame, heat: number) {
    const { at, color, size: pool } = exhaustPool;
    if (!writeSandAxes(frame)) return;
    for (const exit of frame.exits ?? []) {
        at.setFromMatrixPosition(exit.node.matrixWorld);
        const near = 1 - Math.max(at.y - tideWater.wheelRest, 0) / pool.reach;
        if (near <= 0) continue;
        color
            .copy(apexGt.sheath)
            .multiplyScalar(pool.glow * heat * near * near);
        //  On the sand under the jet, a little behind its nozzle.
        at.addScaledVector(flat, pool.back).setY(0.02);
        writePool(batch, exhaustPool);
    }
}

function writeSandAxes(frame: SkinFrame) {
    flat.copy(frame.back).setY(0);
    across.copy(frame.right).setY(0);
    if (flat.lengthSq() < 1e-8 || across.lengthSq() < 1e-8) return false;
    flat.normalize();
    across.normalize();
    return true;
}

/** The atlas fades a single quad to zero at its edges. */
function writePool(batch: EffectBatch, { at, color, size }: LightPool) {
    batch.room(4, 6);
    const first = batch.vertices;
    for (let corner = 0; corner < 4; corner++) {
        const x = corner % 2;
        const y = corner >> 1;
        batch.vertex(
            place
                .copy(at)
                .addScaledVector(across, (2 * x - 1) * size.across)
                .addScaledVector(flat, (2 * y - 1) * size.along),
            color,
            1,
            x * 0.999,
            y * 0.999,
            atlasTiles.soft,
        );
    }
    batch.quad(first, first + 1, first + 2, first + 3);
}

const cameraRight = new Vector3();

/** An exit's sparks: a burst thrown sideways as the boost lights, and a
 *  few embers while it burns, each born lime and cooling to the
 *  sheath. */
function drawSparks(
    batch: EffectBatch,
    camera: Camera,
    frame: SkinFrame,
    {
        isLow,
        exit,
        side,
        hot,
        sheath,
        salt,
    }: {
        isLow: boolean;
        exit: Matrix4;
        side: number;
        hot: Color;
        sheath: Color;
        salt: number;
    },
) {
    if (frame.litSeconds < 0) return;
    root.setFromMatrixPosition(exit);
    if (frame.sparkClearance)
        root.addScaledVector(frame.back, frame.sparkClearance);
    const {
        sparks,
        sparkSeconds,
        ignitionSeconds,
        embers,
        emberSeconds,
        emberGlow,
    } = apexHeat;
    const cooled = sheath.clone().multiplyScalar(1.6);
    const throw_ = (index: number, age: number, life: number, glow: number) => {
        writeThrown(place, velocity, frame, {
            root,
            side,
            out: MathUtils.lerp(2.2, 5, readHash(index, salt + 21)),
            up: MathUtils.lerp(0.4, 2.2, readHash(index, salt + 22)),
            back: MathUtils.lerp(0.3, 2.6, readHash(index, salt + 23)),
            age,
        });
        // The Garage frames the jet to the right of the car.
        if (
            frame.sparkClearance &&
            velocity.dot(
                cameraRight.setFromMatrixColumn(camera.matrixWorld, 0),
            ) < 0
        )
            return;
        const stretch = Math.min(age, apexHeat.sparkStretch);
        tail.copy(place).addScaledVector(velocity, -stretch);
        const share = age / life;
        ink.copy(hot)
            .multiplyScalar(apexHeat.sparkLight * frame.glow)
            .lerp(cooled, Math.sqrt(share));
        writeStreak(batch, camera, {
            from: tail,
            to: place,
            width: apexHeat.sparkWidth,
            color: ink,
            alpha: glow * (1 - share * share),
        });
    };
    if (frame.litSeconds < ignitionSeconds + sparkSeconds.most)
        for (let index = 0; index < sparks; index++) {
            const life = MathUtils.lerp(
                sparkSeconds.least,
                sparkSeconds.most,
                readHash(index, salt + 24),
            );
            const age =
                frame.litSeconds - ignitionSeconds * readHash(index, salt + 25);
            if (age >= 0 && age < life) throw_(index, age, life, 1);
        }
    if (frame.boost <= 0) return;
    for (let index = 0; index < embers; index += isLow ? 2 : 1) {
        const phase = readHash(index, salt + 31);
        const age =
            ((((frame.seconds / emberSeconds + phase) % 1) + 1) % 1) *
            emberSeconds;
        throw_(index + sparks, age, emberSeconds, emberGlow);
    }
}
