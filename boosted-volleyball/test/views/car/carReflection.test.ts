// @vitest-environment node
import {
    BoxGeometry,
    DataUtils,
    EquirectangularReflectionMapping,
    Group,
    HalfFloatType,
    Mesh,
    MeshPhysicalMaterial,
    MeshStandardMaterial,
    Texture,
    Vector3,
} from "three";
import {
    clearcoatNormalView,
    faceDirection,
    materialNormal,
    pmremTexture,
    positionViewDirection,
} from "three/tsl";
import { EnvironmentNode } from "three/webgpu";
import { expect, it } from "vitest";
import {
    carFillName,
    carGlossName,
    coatSandRadiance,
    createCarGlossTexture,
    createCarReflectionTexture,
    glassReflection,
    glossRadiance,
    glossSize,
    glossStrength,
    readCourtGloss,
    showParkedReflections,
    reflectionRadiance,
    reflectionSize,
    setCarReflections,
    writeTexelDirection,
} from "../../../src/views/car/carReflection";
import { CarBody } from "../../../src/views/car/carBodies";
import { decalMaterial } from "../../../src/views/car/carFinish";
import { readNodeSlots } from "../programKeys";

type NodeStandard = MeshStandardMaterial & { envNode?: unknown };

/** A direction at a bearing from +x toward +z and an elevation, degrees. */
function toward(bearing: number, elevation: number) {
    const b = (bearing * Math.PI) / 180;
    const e = (elevation * Math.PI) / 180;
    return new Vector3(
        Math.cos(e) * Math.cos(b),
        Math.sin(e),
        Math.cos(e) * Math.sin(b),
    );
}

const luminance = ({ r, g, b }: { r: number; g: number; b: number }) =>
    0.2126 * r + 0.7152 * g + 0.0722 * b;

/** The radiance a map holds at a bearing and an elevation, decoded from
 *  the half floats the texture uploads. */
function sampleMap(
    bearing: number,
    elevation: number,
    texture: Texture = createCarReflectionTexture(),
) {
    const image = texture.image as {
        data: Uint16Array;
        width: number;
        height: number;
    };
    const u = (((bearing / 360 + 0.5) % 1) + 1) % 1;
    const v = elevation / 180 + 0.5;
    const column = Math.min(image.width - 1, Math.floor(u * image.width));
    const row = Math.min(image.height - 1, Math.floor(v * image.height));
    const at = (row * image.width + column) * 4;
    const [r, g, b] = [0, 1, 2].map((channel) =>
        DataUtils.fromHalfFloat(image.data[at + channel] ?? 0),
    );
    return { r: r ?? 0, g: g ?? 0, b: b ?? 0 };
}

it("has no stand lamp highlights in the court fill or clear coat", () => {
    // Across the first tier, compare the four former lamp directions
    // with the same elevation facing the sea.
    for (const read of [reflectionRadiance, glossRadiance]) {
        const side = luminance(read(toward(90, 14)));
        for (const bearing of [24, 156, 204, 336])
            expect(luminance(read(toward(bearing, 14)))).toBeCloseTo(side);
    }
});

it("keeps a bright band low and warm sand below", () => {
    expect(luminance(reflectionRadiance(toward(0, 80)))).toBeLessThan(0.05);
    expect(luminance(reflectionRadiance(toward(0, 4)))).toBeGreaterThan(
        4 * luminance(reflectionRadiance(toward(0, 25))),
    );
    const sand = reflectionRadiance(toward(90, -5));
    expect(sand.r).toBeGreaterThan(sand.b);
    expect(luminance(reflectionRadiance(toward(90, -85)))).toBeLessThan(
        0.1 * luminance(sand),
    );
});

it("lifts the sky over the arena with haze, which a windscreen facing the sky reflects", () => {
    //  Halfway up the sky and straight overhead: the bare
    //  night sky's luminance is about 0.002.
    const haze = luminance(reflectionRadiance(toward(90, 40)));
    const overhead = luminance(reflectionRadiance(toward(90, 88)));
    expect(overhead).toBeGreaterThan(0.01);
    expect(haze).toBeGreaterThan(overhead);
    expect(haze).toBeLessThan(
        0.25 * luminance(reflectionRadiance(toward(90, 4))),
    );
});

it("keeps the sunlit sand bright under the car down to its steep angles, so undersides lift off black", () => {
    const grazing = luminance(reflectionRadiance(toward(90, -5)));
    expect(luminance(reflectionRadiance(toward(90, -45)))).toBeGreaterThan(
        0.75 * grazing,
    );
    expect(luminance(reflectionRadiance(toward(90, -30)))).toBeGreaterThan(
        0.8 * grazing,
    );
    //  The car's own shadow still darkens it straight down.
    expect(luminance(reflectionRadiance(toward(90, -88)))).toBeLessThan(
        0.1 * grazing,
    );
});

it("uploads the radiance as half floats where three's lookup reads each direction", () => {
    for (const place of [
        { u: 0.1, v: 0.2 },
        { u: 0.5, v: 0.5 },
        { u: 0.8, v: 0.9 },
    ]) {
        const direction = writeTexelDirection(place);
        expect(direction.length()).toBeCloseTo(1);
        expect(
            Math.atan2(direction.z, direction.x) / (2 * Math.PI) + 0.5,
        ).toBeCloseTo(place.u);
        expect(Math.asin(direction.y) / Math.PI + 0.5).toBeCloseTo(place.v);
    }
    const texture = createCarReflectionTexture();
    expect(texture.mapping).toBe(EquirectangularReflectionMapping);
    expect(texture.type).toBe(HalfFloatType);
    expect(texture.image.width).toBe(reflectionSize.width);
    expect(texture.image.height).toBe(reflectionSize.height);
    expect(luminance(sampleMap(0, 6))).toBeGreaterThan(1);
    expect(luminance(sampleMap(45, 70))).toBeLessThan(0.05);
    const sand = sampleMap(90, -5);
    expect(sand.r).toBeGreaterThan(sand.b);
    expect(luminance(sand)).toBeGreaterThan(0.1);
});

it("gives the rally hatch's painted body and glass of every car from one file the same map in full, and nothing else", () => {
    const file = new Group();
    const material = (name: string) => {
        const made = new MeshPhysicalMaterial();
        made.name = name;
        return made;
    };
    const body = material("body");
    const glass = material("glass");
    const paint = material("paint");
    const stripe = material("stripe");
    const tyre = new MeshStandardMaterial();
    for (const each of [body, glass, paint, stripe, tyre])
        file.add(new Mesh(new BoxGeometry(), each));
    setCarReflections(file.clone(true));
    setCarReflections(file.clone(true));
    expect(body.envMap).not.toBeNull();
    expect(glass.envMap).toBe(body.envMap);
    //  The sprung hatch's coats are its own file's.
    expect(paint.envMap).toBeNull();
    expect(stripe.envMap).toBeNull();
    //  The rally hatch's body and glass in full.
    expect(body.envMapIntensity).toBe(1);
    expect(glass.envMapIntensity).toBe(1);
    expect(tyre.envMap).toBeNull();
});

it("gives the sprung hatch's paint the map at 0.9, so it keeps its colour, and its glass, trim and brake lenses the map in full", () => {
    const strengths = {
        paint: 0.9,
        glass: 1,
        trim: 1,
        lampBrake: 1,
    };
    const file = new Group();
    const made = Object.keys(strengths).map((name) => {
        const material = new MeshPhysicalMaterial();
        material.name = name;
        file.add(new Mesh(new BoxGeometry(), material));
        return material;
    });
    setCarReflections(file.clone(true), CarBody.SprungHatch);
    for (const material of made) {
        expect(material.envMap).not.toBeNull();
        expect(material.envMapIntensity).toBe(
            strengths[material.name as keyof typeof strengths],
        );
    }
});

it("gives the buggy's mapped coats and running gear a reflection scaled texel by texel by their surface map's red, and its lens the map in full", () => {
    const file = new Group();
    const made = ["paint", "trim", "gear", "lampRed"].map((name) => {
        const material = new MeshStandardMaterial();
        material.name = name;
        if (name !== "lampRed") material.roughnessMap = new Texture();
        file.add(new Mesh(new BoxGeometry(), material));
        return material;
    });
    setCarReflections(file.clone(true), CarBody.DesertBuggy);
    const [paint, trim, gear, lens] = made as [
        NodeStandard,
        NodeStandard,
        NodeStandard,
        NodeStandard,
    ];
    for (const coat of [paint, trim, gear]) {
        expect(coat.envMap).not.toBeNull();
        expect(coat.envNode).toBeTruthy();
        expect(coat.envMapIntensity).toBe(1);
    }
    expect(paint.envNode).not.toBe(trim.envNode);
    expect(lens.envMap).not.toBeNull();
    expect(lens.envNode ?? null).toBeNull();
});

/** Each value a node and the nodes under it hold: the textures they
 *  read and the constants they multiply by. */
function valuesUnder(node: unknown, found: unknown[] = []) {
    const item = node as {
        value?: unknown;
        getChildren?: () => Iterable<unknown>;
    };
    if (item.value !== undefined) found.push(item.value);
    for (const child of item.getChildren?.() ?? []) valuesUnder(child, found);
    return found;
}

it("gives the rally buggy's coats a reflection scaled by their surface map's red, and its kit's gear, whose red holds occlusion, the map at its plain strength", () => {
    const file = new Group();
    const made = ["paint", "trim", "gear"].map((name) => {
        const material = new MeshStandardMaterial();
        material.name = name;
        material.roughnessMap = new Texture();
        file.add(new Mesh(new BoxGeometry(), material));
        return material;
    });
    setCarReflections(file.clone(true), CarBody.RallyBuggy);
    for (const material of made as NodeStandard[]) {
        const reads = valuesUnder(material.envNode);
        expect(reads.includes(material.roughnessMap), material.name).toBe(
            material.name !== "gear",
        );
        expect(material.envMapIntensity).toBe(1);
    }
    expect(valuesUnder((made[2] as NodeStandard).envNode)).toContain(1);
});

it("lights the rally buggy's tyres by the car's own environment, so their shaded side is not left black", () => {
    const file = new Group();
    const tyre = new MeshStandardMaterial();
    tyre.name = "tyre";
    file.add(new Mesh(new BoxGeometry(), tyre));
    setCarReflections(file, CarBody.RallyBuggy);
    expect((tyre as NodeStandard).envNode).toBeTruthy();
    expect(
        (tyre as { setupEnvironment?: unknown }).setupEnvironment,
    ).toBeTypeOf("function");
});

/** The vertex attributes a node and the nodes under it read. */
function attributesUnder(node: unknown, found: string[] = []) {
    const item = node as {
        getAttributeName?: () => string;
        getChildren?: () => Iterable<unknown>;
    } | null;
    if (!item) return found;
    if (item.getAttributeName) found.push(item.getAttributeName());
    for (const child of item.getChildren?.() ?? [])
        attributesUnder(child, found);
    return found;
}

/** A math or operator node's parts, as three keeps them. */
interface NodeParts {
    op?: string;
    method?: string;
    aNode?: unknown;
    bNode?: unknown;
}

it("tilts the rally buggy's paint coat by the file's crown attribute, turned over on a back face, and leaves the other coats to their own normals", () => {
    const file = new Group();
    const made = ["paint", "trim", "glass"].map((name) => {
        const material = new MeshPhysicalMaterial();
        material.name = name;
        file.add(new Mesh(new BoxGeometry(), material));
        return material;
    });
    setCarReflections(file, CarBody.RallyBuggy);
    const [paint, trim, glass] = made as (MeshPhysicalMaterial & {
        clearcoatNormalNode?: unknown;
    })[];
    //  normalize(the paint's mapped normal + the view-space crown x the face's side)
    const coat = paint?.clearcoatNormalNode as NodeParts;
    expect(coat.method).toBe("normalize");
    const sum = coat.aNode as NodeParts;
    expect(sum.op).toBe("+");
    expect(sum.aNode).toBe(materialNormal);
    const tilt = sum.bNode as NodeParts;
    expect(tilt.op).toBe("*");
    expect(attributesUnder(tilt.aNode)).toEqual(["_crown"]);
    //  The paint is double-sided, and a back face's mapped normal is the
    //  front's turned over, so the tilt turns over by the side's own sign.
    expect(tilt.bNode).toBe(faceDirection);
    expect(trim?.clearcoatNormalNode ?? null).toBeNull();
    expect(glass?.clearcoatNormalNode ?? null).toBeNull();
});

it("reads the rally buggy's paint coat from the gear's own texture on the second UV set, so the image is not uploaded twice", () => {
    const file = new Group();
    const image = { width: 256, height: 256 };
    const gear = new MeshStandardMaterial();
    gear.name = "gear";
    gear.roughnessMap = new Texture(image);
    const paint = new MeshPhysicalMaterial();
    paint.name = "paint";
    //  the loader's clone of the gear's texture for the paint's second UV set
    const clone = gear.roughnessMap.clone();
    clone.channel = 1;
    paint.clearcoatRoughnessMap = clone;
    for (const material of [gear, paint])
        file.add(new Mesh(new BoxGeometry(), material));
    setCarReflections(file, CarBody.RallyBuggy);
    const coat = (
        paint as MeshPhysicalMaterial & { clearcoatRoughnessNode?: unknown }
    ).clearcoatRoughnessNode;
    expect(paint.clearcoatRoughnessMap).toBeNull();
    const reads = texturesUnder(coat);
    expect(reads).toHaveLength(1);
    expect(reads[0]?.value).toBe(gear.roughnessMap);
    expect(attributesUnder(reads[0]?.uvNode)).toEqual(["uv1"]);
});

function texturesUnder(
    node: unknown,
    found: { value: unknown; uvNode: unknown }[] = [],
) {
    const item = node as {
        isTextureNode?: boolean;
        value?: unknown;
        uvNode?: unknown;
        getChildren?: () => Iterable<unknown>;
    } | null;
    if (!item) return found;
    if (item.isTextureNode)
        found.push({ value: item.value, uvNode: item.uvNode });
    for (const child of item.getChildren?.() ?? []) texturesUnder(child, found);
    return found;
}

it("gives the rally buggy's decal sheet the map at 1.1, its side window's weave at 1 and its glass at its own strength, so the windscreen carries the court", () => {
    const file = new Group();
    const made = ["livery", "weave", "glass"].map((name) => {
        const material = new MeshStandardMaterial();
        material.name = name;
        file.add(new Mesh(new BoxGeometry(), material));
        return material;
    });
    setCarReflections(file.clone(true), CarBody.RallyBuggy);
    const [livery, weave, glass] = made as [
        NodeStandard,
        NodeStandard,
        NodeStandard,
    ];
    expect(livery.envMap).not.toBeNull();
    expect(weave.envMap).toBe(livery.envMap);
    expect(glass.envMap).toBe(livery.envMap);
    expect(valuesUnder(livery.envNode)).toContain(1.1);
    expect(valuesUnder(weave.envNode)).toContain(1);
    expect(valuesUnder(glass.envNode)).toContain(glassReflection);
});

/** What a lighting node's setup adds to each of the builder's targets. */
function recordSetup(environment: { setup(builder: unknown): unknown }) {
    const added = new Map<string, unknown[]>();
    const target = (name: string) => ({
        addAssign: (node: unknown) => {
            added.set(name, [...(added.get(name) ?? []), node]);
        },
    });
    environment.setup({
        material: new MeshPhysicalMaterial(),
        renderer: {},
        context: {
            radiance: target("radiance"),
            iblIrradiance: target("irradiance"),
            lightingModel: { clearcoatRadiance: target("clearcoat") },
        },
    });
    return added;
}

/** The car maps a node reads, found anywhere under it. */
function imagesUnder(node: unknown, found = new Set<string>()) {
    const item = node as {
        value?: { isTexture?: boolean; name?: string };
        getChildren?: () => Iterable<unknown>;
    };
    const name = item.value?.isTexture ? item.value.name : undefined;
    if (name === carGlossName || name === carFillName) found.add(name);
    for (const child of item.getChildren?.() ?? []) imagesUnder(child, found);
    return found;
}

it("writes three's environment the reflection, the diffuse and the coat, the targets the rally buggy's own writes", () => {
    const added = recordSetup(
        new EnvironmentNode(pmremTexture(createCarReflectionTexture())),
    );
    expect([...added.keys()].sort()).toEqual([
        "clearcoat",
        "irradiance",
        "radiance",
    ]);
    for (const nodes of added.values()) expect(nodes).toHaveLength(1);
});

it("uses the very texture warmed on the beach when the buggy enters play", () => {
    const glass = new MeshPhysicalMaterial();
    glass.name = "glass";
    showParkedReflections(() => ({
        width: 1,
        height: 1,
        data: new Uint8ClampedArray(4),
    }));
    try {
        const court = readCourtGloss();
        setCarReflections(
            new Mesh(new BoxGeometry(), glass),
            CarBody.RallyBuggy,
        );
        const node = (glass as NodeStandard).envNode;
        const reads = (root: unknown, expected: Texture | string): boolean => {
            const child = root as {
                value?: unknown;
                getChildren?: () => Iterable<unknown>;
            };
            return (
                (typeof expected === "string"
                    ? child.value instanceof Texture &&
                      child.value.name === expected
                    : child.value === expected) ||
                [...(child.getChildren?.() ?? [])].some((next) =>
                    reads(next, expected),
                )
            );
        };
        expect(reads(node, "beachGloss")).toBe(true);
        const capture = () => {
            throw new Error("The sky was already captured");
        };
        showParkedReflections(capture);
        expect(reads(node, "beachGloss")).toBe(true);
        showParkedReflections(null);
        expect(reads(node, court)).toBe(true);
    } finally {
        showParkedReflections(null);
    }
});

it("lights the rally buggy's reflections from the gloss map and its diffuse from the fill map", () => {
    const file = new Group();
    const made = ["paint", "glass", "gear"].map((name) => {
        const material = new MeshPhysicalMaterial();
        material.name = name;
        if (name === "paint") material.roughnessMap = new Texture();
        file.add(new Mesh(new BoxGeometry(), material));
        return material;
    });
    setCarReflections(file, CarBody.RallyBuggy);
    for (const material of made) {
        const own = material as MeshPhysicalMaterial & {
            setupEnvironment?: () => { setup(builder: unknown): unknown };
        };
        const environment = own.setupEnvironment?.();
        if (!environment) throw new Error(`${material.name}: no environment`);
        const added = recordSetup(environment);
        const reads = (target: string) => [
            ...imagesUnder(added.get(target)?.[0]),
        ];
        expect([...added.keys()].sort()).toEqual([
            "clearcoat",
            "irradiance",
            "radiance",
        ]);
        for (const nodes of added.values()) expect(nodes).toHaveLength(1);
        expect(reads("radiance"), material.name).toEqual([carGlossName]);
        expect(reads("clearcoat"), material.name).toEqual([carGlossName]);
        expect(reads("irradiance"), material.name).toEqual([carFillName]);
        //  The gloss strength scales the reflections and not the diffuse.
        const extra = glossStrength.get(material.name);
        if (extra === undefined) continue;
        expect(
            valuesUnder(added.get("radiance")?.[0]),
            material.name,
        ).toContain(extra);
        expect(
            valuesUnder(added.get("clearcoat")?.[0]),
            material.name,
        ).toContain(extra);
        expect(
            valuesUnder(added.get("irradiance")?.[0]),
            material.name,
        ).not.toContain(extra);
    }
});

it("adds the near sand to a coat's own reflection alone, along the coat's mirror direction, and none to the decal sheet's", () => {
    const file = new Group();
    const made = ["paint", "glass", "gear", decalMaterial].map((name) => {
        const material = new MeshPhysicalMaterial();
        material.name = name;
        file.add(new Mesh(new BoxGeometry(), material));
        return material;
    });
    setCarReflections(file, CarBody.RallyBuggy);
    for (const material of made) {
        const own = material as MeshPhysicalMaterial & {
            setupEnvironment?: () => { setup(builder: unknown): unknown };
        };
        const environment = own.setupEnvironment?.();
        if (!environment) throw new Error(`${material.name}: no environment`);
        const added = recordSetup(environment);
        const mirrors = (target: string) =>
            coatMirrorsUnder(added.get(target)?.[0]);
        expect(mirrors("radiance"), material.name).toBe(0);
        expect(mirrors("irradiance"), material.name).toBe(0);
        expect(mirrors("clearcoat"), material.name).toBe(
            material.name === decalMaterial ? 0 : 1,
        );
    }
});

/** How many times a node mirrors the view about the coat's own normal:
 *  the view direction turned toward the surface, reflected about
 *  `clearcoatNormalView`. */
function coatMirrorsUnder(node: unknown, seen = new Set<unknown>()): number {
    if (!node || seen.has(node)) return 0;
    seen.add(node);
    const item = node as {
        method?: string;
        aNode?: { method?: string; aNode?: unknown };
        bNode?: unknown;
        getChildren?: () => Iterable<unknown>;
    };
    const own =
        item.method === "reflect" &&
        item.bNode === clearcoatNormalView &&
        item.aNode?.method === "negate" &&
        item.aNode.aNode === positionViewDirection
            ? 1
            : 0;
    let under = 0;
    for (const child of item.getChildren?.() ?? [])
        under += coatMirrorsUnder(child, seen);
    return own + under;
}

it("paints the gloss map with a lit rim, a bright band low, lit tiers with dark sky between and a dark sky overhead", () => {
    const texture = createCarGlossTexture();
    expect(texture.name).toBe(carGlossName);
    expect(texture.mapping).toBe(EquirectangularReflectionMapping);
    expect(texture.type).toBe(HalfFloatType);
    expect(texture.image.width).toBe(glossSize.width);
    expect(texture.image.height).toBe(glossSize.height);
    const at = (bearing: number, elevation: number) =>
        luminance(sampleMap(bearing, elevation, texture));
    const between = 90;
    //  The rim's line stands over the band under it and the roll above it.
    expect(at(between, 6)).toBeGreaterThan(1.5 * at(between, 3));
    expect(at(between, 6)).toBeGreaterThan(3 * at(between, 12));
    //  The tiers the chase camera's roof and rear plate reflect: rings round
    //  the court, each with dark sky above and below it.
    for (const elevation of [16, 34, 62, 76]) {
        const ring = at(between, elevation);
        expect(ring).toBeGreaterThan(1);
        expect(at(between + 90, elevation)).toBeCloseTo(ring);
        expect(ring).toBeGreaterThan(10 * at(between, elevation - 6));
        expect(ring).toBeGreaterThan(10 * at(between, elevation + 5));
    }
    expect(at(between, 3)).toBeGreaterThan(20 * at(between, 80));
});

it("gives a coat the lit near sand on top of the gloss map, under the same clean edge, so a door's lower half reads lit without lighting the metals", () => {
    const share = (elevation: number) => coatSandRadiance(elevation);
    //  As bright as the stands' tiers, which the roof's coat draws.
    expect(share(-26)).toBeGreaterThan(3);
    expect(share(-21)).toBeGreaterThan(3 * share(-17));
    //  The edge is a ramp, not a step: its middle sits between its ends.
    expect(share(-19)).toBeGreaterThan(share(-17));
    expect(share(-19)).toBeLessThan(share(-21));
    expect(share(-14)).toBe(0);
    expect(share(10)).toBe(0);
    expect(share(-85)).toBe(0);
});

it("paints the gloss map's sand as a door mirrors it: the near sand lit up to a clean edge, the far sand dark above it with one lit line, and the car's shadow straight down", () => {
    const at = (elevation: number) =>
        luminance(glossRadiance(toward(30, elevation)));
    //  A door seen from the lobby mirrors about 8 to 32 degrees down, so
    //  its lower half takes the lit sand and its upper half the far sand.
    expect(at(-26)).toBeGreaterThan(4 * at(-14));
    //  The edge is clean: four degrees take it from dark to lit.
    expect(at(-21)).toBeGreaterThan(3 * at(-17));
    //  The lit line in the far sand, the arena wall's lit foot.
    expect(at(-11)).toBeGreaterThan(3 * at(-14));
    expect(at(-11)).toBeGreaterThan(3 * at(-8));
    expect(at(-26)).toBeGreaterThan(3 * at(-85));
    const sand = glossRadiance(toward(30, -26));
    expect(sand.r).toBeGreaterThan(sand.b);
    //  The line holds round the court, as the wall does.
    expect(at(-11)).toBeCloseTo(luminance(glossRadiance(toward(210, -11))));
});

it("keys the reflections on every rally buggy's own copies of one file's materials as one program each", () => {
    const file = new Group();
    const roughness = new Texture({ width: 4, height: 4 });
    const gear = new MeshStandardMaterial({ name: "gear" });
    gear.roughnessMap = roughness;
    const paint = new MeshPhysicalMaterial({ name: "paint" });
    paint.roughnessMap = roughness;
    paint.clearcoatRoughnessMap = roughness.clone();
    paint.clearcoatRoughnessMap.channel = 1;
    const others = ["trim", "lampRed", decalMaterial, "tyre", "weave", "glass"];
    for (const material of [
        gear,
        paint,
        ...others.map((name) => new MeshPhysicalMaterial({ name })),
    ])
        file.add(new Mesh(new BoxGeometry(), material));
    //  Each car's copy of the file, with its own copy of each material,
    //  as `CarModel` gives a car its paint, sheet and lamps.
    const makeCar = () => {
        const car = file.clone(true);
        car.traverse((item) => {
            if (item instanceof Mesh)
                item.material = (item.material as MeshStandardMaterial).clone();
        });
        setCarReflections(car, CarBody.RallyBuggy);
        return car.children.map(
            (item) => (item as Mesh).material as MeshStandardMaterial,
        );
    };
    const left = makeCar();
    const right = makeCar();
    for (const [at, material] of left.entries()) {
        expect(readNodeSlots(material).length, material.name).toBeGreaterThan(
            0,
        );
        expect(readNodeSlots(right[at] ?? material), material.name).toEqual(
            readNodeSlots(material),
        );
    }
});
