import { useEffect, useMemo, useRef, useState } from "react";
import {
    BufferGeometry,
    Color,
    Float32BufferAttribute,
    MeshStandardMaterial,
} from "three";
import leafBurst from "@spawnite/assets/particles/leaf-burst.json";
import meleePuff from "@spawnite/assets/particles/melee-puff.json";
import { upgrade as purchaseSound } from "@spawnite/assets/sounds";
import { foliage, GroundPaint, Sound, useParticles } from "@spawnite/engine";
import {
    isSiteBought,
    isSiteOnSale,
    saleSites,
    type SaleSite,
    type Site,
    findCheapestSite,
} from "../land/forSale";
import { readIslandLevel, type Juicery } from "../juice/upgrades";
import { islandLevels } from "../land/levels";
import { isOnLevelLand } from "../land/shores";
import { plateau } from "../land/layout";
import { useJuicery } from "./ChainViews";
import { RisingWhenOpen } from "./Rising";
import { readLeafTint } from "./IslandDressing";
import { PriceBadge } from "./PriceBadge";
import { paintLettering } from "./lettering";
import {
    addPlacement,
    hashPoint,
    ScatterBatches,
    type Scatter,
} from "./scatter";
import {
    addBox,
    addPost,
    type Builder,
    finishGeometry,
    type Point,
    ropeColour,
    woodworkMaterial,
} from "./woodwork";

//  The island's land for sale, as Hay Day draws its locked land: each east
//  plot overgrown with grass, scrub and a palm or two over its soil, and
//  each press's site scrub on the sand, each behind a wooden For sale
//  sign. Surveyor's stakes and rope trace the field each becomes, and its
//  price floats over it. As a purchase lands the scrub goes in a burst of
//  leaves and dust, and what it bought rises in its place.

/** The island's own plants, each built by its script under models/. */
const palmModel = "palm";
const shrubModel = "leafy-shrub";
const berryBushModel = "berry-bush";
const flowerBushModel = "flower-bush";

/** Metres between two candidate spots of scrub; each is jittered inside
 *  its cell. Close, so a plot for sale reads as a thicket beside the
 *  island's kept lawn, as Hay Day's locked land does. */
const scrubCell = 1.25;
/** Metres round a sign no scrub stands, so its board reads. */
const signClearance = 1.6;
/** Palms a plot grows. */
const plotPalms = 3;
const fernModel = "tree-fern";

/** The scrub over each site, laid once. */
function layScrub(site: Site, scrub: Scatter) {
    const {
        zone: { centre, size },
        sign,
        isPlot,
    } = site;
    const halfX = size[0] / 2;
    const halfZ = size[1] / 2;
    for (let x = centre[0] - halfX + 0.5; x < centre[0] + halfX; x += scrubCell)
        for (
            let z = centre[1] - halfZ + 0.5;
            z < centre[1] + halfZ;
            z += scrubCell
        ) {
            const spotX = x + (hashPoint(x, z, 31) - 0.5) * scrubCell * 0.8;
            const spotZ = z + (hashPoint(x, z, 32) - 0.5) * scrubCell * 0.8;
            if (Math.hypot(spotX - sign[0], spotZ - sign[1]) < signClearance)
                continue;
            const roll = hashPoint(spotX, spotZ, 33);
            const grown = hashPoint(spotX, spotZ, 34);
            const turn = hashPoint(spotX, spotZ, 35) * Math.PI * 2;
            const position: Point = [spotX, plateau, spotZ];
            //  A hut's site is sand: shrubs alone, thinner, and no bloom.
            if (!isPlot) {
                if (roll < 0.35) continue;
                addPlacement(scrub, shrubModel, {
                    position,
                    yawRadians: turn,
                    scale: (roll < 0.7 ? 0.9 : 0.5) + grown * 0.5,
                });
                continue;
            }
            if (roll < 0.5)
                addPlacement(scrub, shrubModel, {
                    position,
                    yawRadians: turn,
                    scale: 1.1 + grown * 0.8,
                });
            else if (roll < 0.62)
                addPlacement(scrub, berryBushModel, {
                    position,
                    yawRadians: turn,
                    scale: 1 + grown * 0.5,
                });
            else if (roll < 0.69)
                addPlacement(scrub, flowerBushModel, {
                    position,
                    yawRadians: turn,
                    scale: 0.9 + grown * 0.5,
                });
            else if (roll < 0.75)
                addPlacement(scrub, fernModel, {
                    position,
                    yawRadians: turn,
                    scale: 0.35 + grown * 0.15,
                });
            else
                addPlacement(scrub, shrubModel, {
                    position,
                    yawRadians: turn,
                    scale: 0.5 + grown * 0.3,
                });
        }
    if (!isPlot) return;
    for (let palm = 0; palm < plotPalms; palm++) {
        const along = (palm + 0.5) / plotPalms;
        const x =
            centre[0] -
            halfX +
            size[0] * along +
            (hashPoint(centre[0], palm, 36) - 0.5) * 2;
        const z = centre[1] + (hashPoint(centre[1], palm, 37) - 0.5) * size[1];
        addPlacement(scrub, palmModel, {
            position: [x, plateau, z],
            yawRadians: hashPoint(x, z, 6) * Math.PI * 2,
            scale: 0.75 + hashPoint(x, z, 7) * 0.3,
        });
    }
}

/** The leaves' tints, from forest to olive by each plant's spot, as the
 *  island's other palms and shrubs wear them. */
function tintScrub(scrub: Scatter) {
    for (const model of [palmModel, shrubModel])
        for (const placement of scrub.get(model) ?? []) {
            const [x, , z] = placement.position;
            placement.tint = readLeafTint(x, z);
        }
}

//  The grass over a plot's soil: the map's tilled ground stays under it, so
//  the purchase lifts the paint and the soil is there. It paints the plot's
//  own cells, which the map tills, and blends into the sand and the lawn
//  round them as the soil does once bought.

//  The For sale sign: a cream board on two posts, lettered in red.

const boardColour = new Color("#f3e3bd");
const trimColour = new Color("#8a5a34");
/** The board's size and the height of its foot: large for a sign, as
 *  Hay Day's land signs are, so it reads from the core view. */
const board = { width: 2.2, height: 0.95, depth: 0.09, foot: 1 };
const signPost = { radius: 0.1, height: 2.1 };
/** The lettering's quad over the board's face. */
const lettering = { width: 2, height: 0.625 };
const letteringColour = "#b3322a";

function addSign(builder: Builder, { sign: [x, z], signTurnRadians }: Site) {
    const along: [number, number] = [
        Math.cos(signTurnRadians),
        -Math.sin(signTurnRadians),
    ];
    for (const side of [-1, 1])
        addPost(builder, {
            foot: [
                x + along[0] * side * (board.width / 2 - 0.12),
                plateau,
                z + along[1] * side * (board.width / 2 - 0.12),
            ],
            ...signPost,
        });
    addBox(builder, {
        foot: [x, plateau + board.foot - 0.05, z],
        size: [board.width + 0.1, board.height + 0.1, board.depth * 0.6],
        turn: signTurnRadians,
        colour: trimColour,
    });
    addBox(builder, {
        foot: [x, plateau + board.foot, z],
        size: [board.width, board.height, board.depth],
        turn: signTurnRadians,
        colour: boardColour,
    });
}

/** The lettering's quad, facing the way the board does. */
function addLettering(
    positions: number[],
    uvs: number[],
    { sign: [x, z], signTurnRadians }: Site,
) {
    const across: [number, number] = [
        Math.cos(signTurnRadians),
        -Math.sin(signTurnRadians),
    ];
    const out: [number, number] = [
        Math.sin(signTurnRadians),
        Math.cos(signTurnRadians),
    ];
    const front = board.depth / 2 + 0.006;
    const middleX = x + out[0] * front;
    const middleZ = z + out[1] * front;
    const middleY = plateau + board.foot + board.height / 2;
    const halfWidth = lettering.width / 2;
    const halfHeight = lettering.height / 2;
    const corner = (u: number, v: number): number[] => [
        middleX + across[0] * halfWidth * (u * 2 - 1),
        middleY + halfHeight * (v * 2 - 1),
        middleZ + across[1] * halfWidth * (u * 2 - 1),
    ];
    for (const [u, v] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
        [1, 1],
        [0, 1],
    ]) {
        positions.push(...corner(u, v));
        uvs.push(u, v);
    }
}

/** Each sign's lettering, painted once: FOR SALE, or the level that
 *  opens a locked site, such as LEVEL 2. */
const letteringMaterials = new Map<string, MeshStandardMaterial | null>();

function readLetteringMaterial(text: string) {
    let material = letteringMaterials.get(text);
    if (material === undefined) {
        material = paintLettering(text, letteringColour);
        letteringMaterials.set(text, material);
    }
    return material;
}

const forSaleText = "FOR SALE";

//  The stakes: a surveyor's peg every 2 m along the site's edge, a rope
//  between them, and a red flag on each corner's peg.

const stake = { radius: 0.06, height: 0.8 };
const ropeHeight = 0.62;
const rope = 0.05;
const stakeSpan = 2;
const flagColour = new Color("#d8402e");

function addStakes(builder: Builder, { zone }: Site) {
    const [x, z] = zone.centre;
    const halfX = zone.size[0] / 2;
    const halfZ = zone.size[1] / 2;
    const corners: [number, number][] = [
        [x - halfX, z - halfZ],
        [x + halfX, z - halfZ],
        [x + halfX, z + halfZ],
        [x - halfX, z + halfZ],
    ];
    corners.forEach(([fromX, fromZ], side) => {
        const [toX, toZ] = corners[(side + 1) % corners.length];
        const length = Math.hypot(toX - fromX, toZ - fromZ);
        const spans = Math.max(1, Math.round(length / stakeSpan));
        for (let span = 0; span < spans; span++) {
            const share = span / spans;
            addPost(builder, {
                foot: [
                    fromX + (toX - fromX) * share,
                    plateau,
                    fromZ + (toZ - fromZ) * share,
                ],
                ...stake,
            });
        }
        addBox(builder, {
            foot: [
                (fromX + toX) / 2,
                plateau + ropeHeight - rope,
                (fromZ + toZ) / 2,
            ],
            size: [rope, rope, length],
            turn: Math.atan2(toX - fromX, toZ - fromZ),
            colour: ropeColour,
        });
        const top: Point = [fromX, plateau + stake.height - 0.22, fromZ];
        addBox(builder, {
            foot: [top[0] + 0.18, top[1], top[2]],
            size: [0.34, 0.22, 0.02],
            turn: 0,
            colour: flagColour,
        });
    });
}

/** What the sites still locked draw: the scrub, and for those with a
 *  sign the signs' and stakes' wood and each sign's lettering, by its
 *  text. */
interface SaleDrawing {
    scrub: Scatter;
    signs: BufferGeometry;
    lettering: Map<string, BufferGeometry>;
}

interface LetterQuads {
    positions: number[];
    uvs: number[];
}

function buildDrawing(
    sites: readonly Site[],
    signed: ReadonlyMap<Site, string>,
): SaleDrawing {
    const scrub: Scatter = new Map();
    const letters = new Map<string, LetterQuads>();
    const signs: Builder = { positions: [], colours: [] };
    for (const site of sites) {
        layScrub(site, scrub);
        const text = signed.get(site);
        if (!text) continue;
        addSign(signs, site);
        addStakes(signs, site);
        let quads = letters.get(text);
        if (!quads) {
            quads = { positions: [], uvs: [] };
            letters.set(text, quads);
        }
        addLettering(quads.positions, quads.uvs, site);
    }
    tintScrub(scrub);
    return {
        scrub,
        signs: finishGeometry(signs),
        lettering: new Map(
            [...letters].map(([text, quads]) => [text, finishTextured(quads)]),
        ),
    };
}

function finishTextured({ positions, uvs }: LetterQuads) {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
    geometry.computeVertexNormals();
    return geometry;
}

/** Each set of sites drawn, by the key of each site's state, so a
 *  purchase builds its drawing once. */
const drawings = new Map<string, SaleDrawing>();

function readDrawing(
    key: string,
    sites: readonly Site[],
    signed: ReadonlyMap<Site, string>,
) {
    let drawing = drawings.get(key);
    if (!drawing) {
        drawing = buildDrawing(sites, signed);
        drawings.set(key, drawing);
    }
    return drawing;
}

interface SaleDrawingViewProps {
    /** The key of the sites' state, which builds the drawing once. */
    drawingKey: string;
    sites: readonly Site[];
    signed: ReadonlyMap<Site, string>;
}

/** The scrub, signs and stakes of a level's sites still locked. */
function SaleDrawingView({ drawingKey, sites, signed }: SaleDrawingViewProps) {
    const drawing = readDrawing(drawingKey, sites, signed);
    return (
        <>
            <ScatterBatches scatter={drawing.scrub} material={foliage} />
            <mesh
                geometry={drawing.signs}
                material={woodworkMaterial}
                castShadow
                receiveShadow
            />
            {[...drawing.lettering].map(([text, geometry]) => {
                const material = readLetteringMaterial(text);
                return (
                    material && (
                        <mesh
                            key={text}
                            geometry={geometry}
                            material={material}
                        />
                    )
                );
            })}
        </>
    );
}

/** Puffs of dust round a bought site's edge and a burst of leaves over it,
 *  as its scrub clears. */
function useClearingBursts(bought: readonly Site[] | null) {
    const particles = useParticles();
    const shown = useRef<readonly Site[] | null>(null);
    const [chimes, setChimes] = useState(0);
    const [chimeAt, setChimeAt] = useState<Point>([0, 0, 0]);
    useEffect(() => {
        //  The sites the page found bought clear with no burst.
        if (!bought) return;
        const before = shown.current;
        shown.current = bought;
        if (!before) return;
        for (const site of bought) {
            if (before.includes(site)) continue;
            const [x, z] = site.zone.centre;
            const [width, depth] = site.zone.size;
            for (const [cornerX, cornerZ] of [
                [-1, -1],
                [1, -1],
                [1, 1],
                [-1, 1],
                [0, 0],
            ])
                particles.spawn(meleePuff, {
                    at: {
                        x: x + (cornerX * width) / 2,
                        y: plateau + 0.4,
                        z: z + (cornerZ * depth) / 2,
                    },
                });
            for (const share of [-0.25, 0.25])
                particles.spawn(leafBurst, {
                    at: { x: x + share * width, y: plateau + 1, z },
                });
            setChimeAt([x, plateau + 1.5, z]);
            setChimes((count) => count + 1);
        }
    }, [bought, particles]);
    return { chimes, chimeAt };
}

/** Whether the island has bought the site for sale at `index`. */
function isSiteCleared(juicery: Juicery, index: number) {
    return isSiteBought(juicery, saleSites[index]);
}

/** What the sign over a site reads: FOR SALE while it is on sale, or
 *  null for none, as a site its level does not sell yet stands as scrub
 *  alone. A later level's land is sea until it rises, so no sign names
 *  a level. */
function readSignText(juicery: Juicery, site: SaleSite) {
    return isSiteOnSale(juicery, site) ? forSaleText : null;
}

/** The level whose land first holds each site: the sites a level's
 *  upgrade reveals rise together, after its land. */
const siteLevels = new Map<SaleSite, number>();

function readSiteLevel(site: SaleSite) {
    let level = siteLevels.get(site);
    if (level === undefined) {
        level =
            islandLevels.findIndex((_, index) =>
                isOnLevelLand(index + 1, ...site.zone.centre),
            ) + 1;
        siteLevels.set(site, level);
    }
    return level;
}

/** Where a level's sites rise from: the middle of their ground. */
function readSitesFoot(sites: readonly SaleSite[]): Point {
    const sum = sites.reduce(
        ([x, z], { zone: { centre } }) => [x + centre[0], z + centre[1]],
        [0, 0],
    );
    return [sum[0] / sites.length, plateau, sum[1] / sites.length];
}

export function LandForSale() {
    const juicery = useJuicery();
    const level = readIslandLevel(juicery);
    //  A site on land the island's level has not reached stands in the
    //  sea, so it draws nothing, as a cleared one does.
    const clearedKey = juicery
        ? saleSites
              .map((site, index) =>
                  isSiteCleared(juicery, index) ||
                  !isOnLevelLand(level, ...site.zone.centre)
                      ? 1
                      : 0,
              )
              .join("")
        : null;
    const cleared = useMemo(
        () =>
            clearedKey === null
                ? null
                : saleSites.filter((_, index) => clearedKey[index] === "1"),
        [clearedKey],
    );
    const { chimes, chimeAt } = useClearingBursts(cleared);
    //  Nothing draws before the island's record arrives, so a cleared site
    //  never shows its scrub for a moment.
    if (!juicery || clearedKey === null || !cleared) return null;
    const locked = saleSites.filter((site) => !cleared.includes(site));
    const signed = new Map<SaleSite, string>();
    for (const site of locked) {
        const text = readSignText(juicery, site);
        if (text) signed.set(site, text);
    }
    const onSale = saleSites.filter(
        (site) => !cleared.includes(site) && isSiteOnSale(juicery, site),
    );
    const cheapest = findCheapestSite(onSale);
    return (
        <>
            {locked
                .filter(({ isPlot }) => isPlot)
                .map(({ zone: { centre, size } }) => (
                    <GroundPaint
                        key={centre.join(",")}
                        material="grass"
                        center={centre}
                        size={size}
                    />
                ))}
            {[...new Set(saleSites.map(readSiteLevel))].map((siteLevel) => {
                const sites = locked.filter(
                    (site) => readSiteLevel(site) === siteLevel,
                );
                return (
                    <RisingWhenOpen
                        key={siteLevel}
                        isOpen={sites.length > 0}
                        foot={readSitesFoot(
                            saleSites.filter(
                                (site) => readSiteLevel(site) === siteLevel,
                            ),
                        )}
                        group={`sale-${siteLevel}`}
                    >
                        {/*  One price over the island at a time, the next
                             purchase within reach, risen with its site;
                             every sign's bubble names its own. */}
                        {cheapest && readSiteLevel(cheapest) === siteLevel && (
                            <PriceBadge
                                key={cheapest.purchase}
                                site={cheapest}
                            />
                        )}
                        <SaleDrawingView
                            drawingKey={`${clearedKey}:${siteLevel}:${sites
                                .map((site) => signed.get(site) ?? "")
                                .join(",")}`}
                            sites={sites}
                            signed={signed}
                        />
                    </RisingWhenOpen>
                );
            })}
            {chimes > 0 && (
                <Sound key={chimes} url={purchaseSound} position={chimeAt} />
            )}
        </>
    );
}
