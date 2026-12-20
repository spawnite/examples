import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import { type Material, MeshStandardMaterial, type Texture } from "three";
import {
    cameraPosition,
    float,
    mix,
    positionGeometry,
    positionWorld,
    smoothstep,
    texture,
    uniform,
    uv,
    vec2,
    vec3,
} from "three/tsl";
import {
    Entity,
    GroundPaint,
    GroundTrait,
    hashNumbers,
    InstancedModel,
    NavMeshModifier,
    QualityGroup,
    QualityLevel,
    requireHeightfieldSurface,
    useActiveQualityLevel,
    useQueryFirst,
    useTrait,
    useWorld,
    Views,
    type InstancePlacement,
    type ModelMaterial,
} from "@spawnite/engine";
import { inverseExposure } from "@spawnite/engine/nodes";
//  The hero pine's model, registered with its manifest.
import "../models";
import { gameMap } from "../lantern/valley";
import { useFrameSieges } from "../night/frameSieges";
import { readKneelDip } from "../pine/kneelDip";
import { nightScreenExposure } from "../scenes/forestLooks";
import {
    pineCrown,
    pineModel,
    pineScale,
    pineTrunk,
    readPineSeat,
} from "./pineShape";
import { paintedSpruces } from "./treeLevels";

//  The Pine: the valley's one landmark, the hero pine standing at the
//  trunk the line and the bands are measured from, solid on the room and
//  the page. One level at every distance, so it never switches and never
//  pops, and never fades: its trunk can hide a character. Its crown
//  glows amber by night and inside its event's dark, with emission alone,
//  lighting nothing, held through the frame's exposure so every hour and
//  every quality level shows one colour.

const heroPine = `assets/forest/${pineModel}.glb`;

const lowLevels = [QualityLevel.Minimum, QualityLevel.Low];

/** The crown's glow, a fire inside the crown in the lantern's amber
 *  family: hottest at the crown's heart round the trunk, cooling to a deep
 *  ember orange and a fifth of the heat at the spray tips. The needles'
 *  own picture carries the form. Its strength rises with the distance it
 *  is seen from: under bloom's threshold near the fort, where a stronger
 *  heart clipped to a cream mass that outshone the fort from the road at
 *  35 and 60 m, and today's beacon across the lake, where 0.4 alone all
 *  but lost it. Linear colours, held at an exposure of 1 as the game's
 *  other held glows are. Provisional, read from the night shots at the
 *  road's 35 and 60 m, the yard and across the lake. */
const crownGlow = {
    heart: vec3(1, 0.5, 0.12),
    tips: vec3(0.8, 0.2, 0.03),
    /** The heart's strength at the needles' mean, seen from `near`
     *  metres or less and from `far` or more, rising between. */
    strength: { near: 0.4, far: 2.4 },
    near: 150,
    far: 400,
    /** The share of the heart's heat the tips keep. */
    tipShare: 0.22,
    /** Metres from the trunk's axis where the heat starts to fall, and
     *  where it reaches the tips', past the crown's 14 m drip line. */
    from: 2,
    to: 16,
    /** The needles' mean linear luminance, which the picture is read
     *  against, and the most it may brighten a spray's tips. */
    needleLuminance: 0.084,
    brightest: 2,
};

/** The trunk's warm foot by night: the yard's braziers and lamps read on
 *  its bark, in the lanterns' amber, full to `full` metres over its seat
 *  and gone by `gone`, so from the yard and the gate the trunk stands as a
 *  lit column rather than a black one. Emission alone, as the crown's:
 *  it lights nothing. The bark's own picture carries its furrows. */
const trunkGlow = {
    colour: vec3(1, 0.6, 0.3),
    /** The bark's strength at its mean, held at an exposure of 1. */
    strength: 0.08,
    full: 4,
    gone: 15,
    /** The bark's mean linear luminance, which its picture is read
     *  against, and the most a channel of a ridge may reach. */
    barkLuminance: 0.068,
    brightest: 2,
};

/** The square inscribed in the trunk's solid, which the navmesh stands as
 *  a prism of twelve sides, and the height it reaches over the seat: the
 *  ground inside the trunk that no route may end on. */
const insideTrunk = Math.SQRT2 * pineTrunk.solidRadius * Math.cos(Math.PI / 12);
const insideHeight = 4;

/** The share of the night at the Pine, which each frame writes. */
const glowShare = uniform(0);

/** The floor under the crown: the burn floor's unburnt needle duff, a
 *  material the valley's ground resolves already, so the disc takes no
 *  sampler of the ground's last one. On each map cell whose
 *  centre lies within the crown's drip line, give or take a cell by the
 *  cell's own draw, so its edge is ragged rather than a ring. The forest
 *  edge's ground resolves every material it can draw, so it takes none. */
const crownFloor = { material: "unburnt-duff", maps: new Set(["valley"]) };

/** The map cells under the Pine's crown, each by its middle. */
function listCrownFloor(cell: number): [number, number][] {
    const cells: [number, number][] = [];
    const reach = Math.ceil(pineCrown.radius / cell) + 1;
    const column0 = Math.floor(pineTrunk.x / cell);
    const row0 = Math.floor(pineTrunk.z / cell);
    for (let column = column0 - reach; column <= column0 + reach; column++)
        for (let row = row0 - reach; row <= row0 + reach; row++) {
            const x = (column + 0.5) * cell;
            const z = (row + 0.5) * cell;
            const edge =
                pineCrown.radius + (hashNumbers(column, row, 41) - 0.5) * cell;
            if (Math.hypot(x - pineTrunk.x, z - pineTrunk.z) < edge)
                cells.push([x, z]);
        }
    return cells;
}

/** `paint`, its needles and its trunk's foot made able to glow, as
 *  `crownGlow` and `trunkGlow` say, at the night's share at the Pine. */
const dressPineGlow =
    (paint: ModelMaterial): ModelMaterial =>
    (original: Material) => {
        const worn = paint(original);
        if (
            worn instanceof MeshStandardMaterial &&
            worn.map &&
            !worn.emissiveNode
        ) {
            if (original.name === "foliage")
                worn.emissiveNode = createCrownGlow(worn.map);
            else if (original.name === "bark")
                worn.emissiveNode = createTrunkGlow(worn.map);
        }
        return worn;
    };

/** The crown's emission over the needles' picture `map`. */
function createCrownGlow(map: Texture) {
    const needles = texture(map, uv())
        .rgb.dot(vec3(0.2126, 0.7152, 0.0722))
        .div(crownGlow.needleLuminance)
        .min(crownGlow.brightest);
    const away = positionWorld.xz.sub(vec2(pineTrunk.x, pineTrunk.z)).length();
    const heart = float(1).sub(smoothstep(crownGlow.from, crownGlow.to, away));
    const heat = mix(float(crownGlow.tipShare), float(1), heart);
    const seen = positionWorld.distance(cameraPosition);
    const seenStrength = mix(
        float(crownGlow.strength.near),
        float(crownGlow.strength.far),
        smoothstep(crownGlow.near, crownGlow.far, seen),
    );
    return mix(crownGlow.tips, crownGlow.heart, heart)
        .mul(heat)
        .mul(needles)
        .mul(seenStrength)
        .mul(glowShare)
        .mul(inverseExposure.mul(nightScreenExposure));
}

/** The trunk's emission over the bark's picture `map`, by the height over
 *  its seat in the model's own metres at the Pine's scale. */
function createTrunkGlow(map: Texture) {
    const bark = texture(map, uv()).rgb.div(trunkGlow.barkLuminance);
    const rise = positionGeometry.y.mul(pineScale);
    const foot = float(1).sub(smoothstep(trunkGlow.full, trunkGlow.gone, rise));
    return bark
        .min(trunkGlow.brightest)
        .mul(trunkGlow.colour)
        .mul(foot)
        .mul(trunkGlow.strength)
        .mul(glowShare)
        .mul(inverseExposure.mul(nightScreenExposure));
}

const pineLook = {
    near: dressPineGlow(paintedSpruces.pine.near),
    low: dressPineGlow(paintedSpruces.pine.low),
};

/** The Pine's tree at the trunk, on its seat, and its glow. */
export function PineTree() {
    const groundSurface = useTrait(
        useQueryFirst(GroundTrait),
        GroundTrait,
    )?.surface;
    const surface = groundSurface && requireHeightfieldSurface(groundSurface);
    const low = lowLevels.includes(useActiveQualityLevel(QualityGroup.Foliage));
    const instances = useMemo(
        (): InstancePlacement[] | null =>
            surface
                ? [readPineSeat((x, z) => surface.readHeightAt({ x, z }))]
                : null,
        [surface],
    );
    const cell = surface?.cell;
    const floor = useMemo(
        () =>
            cell && crownFloor.maps.has(gameMap) ? listCrownFloor(cell) : null,
        [cell],
    );
    if (!instances) return null;
    return (
        <>
            {floor && (
                <GroundPaint material={crownFloor.material} positions={floor} />
            )}
            <InstancedModel
                model={heroPine}
                instances={instances}
                material={low ? pineLook.low : pineLook.near}
            />
            {/* ponytail: the navmesh bakes a placed model's solid as its
                outline alone, so the ground inside a trunk this wide stands
                as an island a route to the flame ends on. Laying floors
                inside a model's solid in the bake, as an entity's collider
                has, lifts it. */}
            <Entity
                position={[
                    instances[0].position[0],
                    instances[0].position[1] + insideHeight / 2,
                    instances[0].position[2],
                ]}
            >
                <NavMeshModifier
                    size={[insideTrunk, insideHeight, insideTrunk]}
                    cost={Infinity}
                    padding={0}
                />
            </Entity>
            <Views>
                <PineGlow />
            </Views>
        </>
    );
}

/** Writes the Pine's glow each frame, the crown's and the trunk's foot's
 *  alike: the lamps' share of the night where the Pine stands, the
 *  world's night or its event's dark over it, dipped as the Warden
 *  kneels. */
function PineGlow() {
    const world = useWorld();
    const sieges = useFrameSieges();
    useFrame(() => {
        const share = sieges.readLampShareAt(pineTrunk.x, pineTrunk.z);
        glowShare.value = share * readKneelDip(world);
    });
    return null;
}
