import {
    CatmullRomCurve3,
    CircleGeometry,
    type Curve,
    Matrix4,
    QuadraticBezierCurve3,
    TubeGeometry,
    Vector3,
} from "three";
import { fillAttribute, readPlain, still } from "../venue/venueGeometry";
import { Fixture, type GlowRecord, type HaloSpot } from "../light/glowRule";
import { VenueScreen } from "../venue/venueScreens";
import { lobbyLight } from "../light/lobbyLight";
import models from "../../models.json";
import type { BeachMesh, LobbyPlacement } from "./LobbyModels";

interface StringOptions {
    id: string;
    line: Curve<Vector3>;
    count: number;
    radius: number;
    palm?: LobbyPlacement;
}

function hangString({ id, line, count, radius, palm }: StringOptions) {
    // The trunk and wire share the wind weights in sunset_palms.py.
    const wind = (y: number) => (palm ? 0.064 * ((y - palm.y) / 7.83) ** 2 : 0);
    const wire = new TubeGeometry(
        line,
        palm ? 96 : count + 1,
        palm ? 0.011 : 0.021,
        4,
    );
    const cable = readPlain(
        fillAttribute(
            wire,
            "color",
            palm ? [0.18, 0.07, 0.025] : [0.06, 0.035, 0.025],
        ),
        new Matrix4(),
    );
    wire.dispose();
    if (palm) {
        const positions = cable.getAttribute("position");
        const drift = cable.getAttribute("drift");
        for (let index = 0; index < positions.count; index++)
            drift.setX(index, wind(positions.getY(index)));
    }
    // The beach sees each globe head on. Keep the lens in the existing
    // glow mesh and center the soft edge on the same point.
    const disk = new CircleGeometry(radius, 8).rotateY(-Math.PI / 2);
    const bulbs = [];
    const matrix = new Matrix4();
    const halos: HaloSpot[] = [];
    const [red, green, blue] = lobbyLight.lamp.linear;
    const tint = palm
        ? [red, green * 0.76, blue * 0.54]
        : lobbyLight.lamp.linear;
    for (let index = 1; index <= count; index++) {
        const at = line.getPointAt(index / (count + 1));
        if (!palm) at.y -= radius;
        const reach = wind(at.y);
        const power = 0.86 + 0.14 * Math.sin(index * 1.91);
        const color = tint.map((value) => value * power);
        fillAttribute(disk, "color", [...color, 1 - reach]);
        bulbs.push(readPlain(disk, matrix.makeTranslation(at)));
        halos.push({
            x: at.x,
            y: at.y,
            z: at.z,
            faceHalf: radius,
            size: radius * (palm ? 3.75 : 3.9),
            color: color.map((value) => value * (palm ? 0.72 : 0.78)),
            drift: reach ? { ...still, wind: reach } : still,
        });
    }
    disk.dispose();
    const record: GlowRecord<VenueScreen> = {
        id,
        kind: Fixture.Bulb,
        halos,
        haloScreens: [VenueScreen.Home],
        streaks: [],
        streakScreens: [],
    };
    return { cable, bulbs, record };
}

function drape([start, end]: [Vector3, Vector3], sag: number) {
    const control = start.clone().lerp(end, 0.5);
    control.y -= 2 * sag;
    return new QuadraticBezierCurve3(start, control, end);
}

// Follow the tapered rings of sunset_palms.py, including the 2/3 export scale.
function wrapPalm(palm: LobbyPlacement) {
    const points = [];
    const turn = 2 * Math.PI;
    for (let index = 0; index <= 144; index++) {
        const fraction = index / 144;
        const t = 0.12 + 0.82 * fraction;
        const lean =
            t - 0.09 * Math.sin(turn * t) - 0.1 * Math.sin(Math.PI * t) ** 2;
        const radius =
            0.263 + 0.23 * (1 - t) ** 1.9 + 0.54 * Math.exp(-24 * t) + 0.035;
        const angle = turn * 5 * fraction;
        points.push(
            new Vector3(
                palm.x + ((radius * Math.cos(angle) - 0.26 * lean) * 2) / 3,
                palm.y + ((11.745 * t - 0.22) * 2) / 3,
                palm.z + ((radius * Math.sin(angle) - 4.26 * lean) * 2) / 3,
            ),
        );
    }
    return new CatmullRomCurve3(points);
}

export function* hangBeachStrings(placements: readonly LobbyPlacement[]) {
    const tower = placements.find(
        ({ path }) => path === models["sunset-lookout"].path,
    );
    const kiosk = placements.find(
        ({ path }) => path === models["sunset-strand"].path,
    );
    const palm = placements.find(
        ({ path }) => path === models["sunset-lean"].path,
    );
    if (tower) {
        const base = new Vector3(tower.x, tower.y, tower.z);
        // The palm above the kiosk and the lookout's seaward handrail.
        if (kiosk)
            yield hangString({
                id: "lookout-string/kiosk",
                line: drape(
                    [
                        base.clone().add(new Vector3(-2.54, 7.54, -2.54)),
                        new Vector3(
                            kiosk.x + 15.5,
                            kiosk.y + 10,
                            kiosk.z - 1.4,
                        ),
                    ],
                    1.67,
                ),
                count: 13,
                radius: 0.091,
            });
        yield hangString({
            id: "lookout-string/deck",
            line: drape(
                [
                    base.clone().add(new Vector3(-2.65, 6.35, -2.54)),
                    base.clone().add(new Vector3(-2.65, 6.35, 2.54)),
                ],
                0.48,
            ),
            count: 11,
            radius: 0.055,
        });
    }
    if (palm)
        yield hangString({
            id: "palm-wrap/lean",
            line: wrapPalm(palm),
            count: 32,
            radius: 0.041,
            palm,
        });
}

// Only the Home mesh owns these colors. Bake the short falloff once,
// so dozens of tiny bulbs need no live lights or extra shadow maps.
export function warmByStrings(mesh: BeachMesh, lamps: readonly HaloSpot[]) {
    const palm = mesh.path === models["sunset-lean"].path;
    if (!palm && mesh.path !== models["sunset-lookout"].path) return;
    const positions = mesh.geometry.getAttribute("position");
    const colors = mesh.geometry.getAttribute("color");
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox;
    const nearby = lamps.filter(
        ({ x, y, z }) => box && box.distanceToPoint(new Vector3(x, y, z)) < 1.5,
    );
    for (let index = 0; index < positions.count; index++) {
        const x = positions.getX(index);
        const y = positions.getY(index);
        const z = positions.getZ(index);
        let spill = 0;
        for (const lamp of nearby) {
            const distance =
                (x - lamp.x) ** 2 + (y - lamp.y) ** 2 + (z - lamp.z) ** 2;
            if (distance < 2.25)
                spill += (1 - distance / 2.25) ** 2 / (1 + 8 * distance);
        }
        if (!spill) continue;
        const warmth = Math.min(1.6, spill * (palm ? 0.32 : 1.25));
        colors.setXYZ(
            index,
            Math.min(1, colors.getX(index) * (1 + warmth)),
            Math.min(1, colors.getY(index) * (1 + warmth * 0.43)),
            Math.min(1, colors.getZ(index) * (1 + warmth * 0.08)),
        );
    }
}
