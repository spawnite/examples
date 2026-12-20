import {
    defineMapObject,
    Emitter,
    MapObjectPlacement,
    Views,
    type EmitterRateOptions,
    type MapObjectViewProps,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import {
    dustMotes,
    fallingLeaves,
    fallingPetals,
    fireflies,
    measureAreaRate,
} from "../particles";

/** What a particle area fills its air with. */
export enum ParticleAreaEffect {
    Fireflies = "fireflies",
    DustMotes = "dust-motes",
    FallingLeaves = "falling-leaves",
    FallingPetals = "falling-petals",
}

/** Each effect's preset, its rate by the hour and the weather, and how far
 *  over the ground its box starts. */
export const particleAreaEffects: Record<
    ParticleAreaEffect,
    { effect: object; rate: EmitterRateOptions; lift: number }
> = {
    //  The reference's fireflies: by night only, none in the rain.
    [ParticleAreaEffect.Fireflies]: {
        effect: fireflies,
        rate: { day: 0, weather: "fireflies" },
        lift: 0.3,
    },
    //  The reference's dust: by day only, thinned in the rain.
    [ParticleAreaEffect.DustMotes]: {
        effect: dustMotes,
        rate: { night: 0, weather: "dust" },
        lift: 0.2,
    },
    [ParticleAreaEffect.FallingLeaves]: {
        effect: fallingLeaves,
        rate: { weather: "leaves" },
        lift: 0,
    },
    [ParticleAreaEffect.FallingPetals]: {
        effect: fallingPetals,
        rate: { weather: "leaves" },
        lift: 0,
    },
};

export const particleAreaFields = z.strictObject({
    effect: z
        ._default(z.enum(ParticleAreaEffect), ParticleAreaEffect.Fireflies)
        .check(
            z.describe(
                "What fills the air: fireflies by night, dust motes by day, or falling leaves or petals.",
            ),
        ),
    height: z
        ._default(z.number().check(z.gt(0), z.lte(12)), 2.5)
        .check(z.describe("How high the air it fills stands, in metres.")),
    density: z
        ._default(z.number().check(z.gte(0), z.lte(8)), 1)
        .check(
            z.describe(
                "× the effect's own count over each square metre; 0 for none.",
            ),
        ),
});

type ParticleAreaFields = z.output<typeof particleAreaFields>;

/** What `AreaParticles` takes: the area's fields, and its size. */
export interface AreaParticlesProps extends Partial<ParticleAreaFields> {
    /** Metres across x and z. */
    size: readonly [width: number, depth: number];
}

/** A particle area's air, for a scene's own JSX as the map object's view
 *  draws it: centred on its parent, standing on the ground there. */
export function AreaParticles({ size, ...given }: AreaParticlesProps) {
    const fields = particleAreaFields.parse(given);
    const { effect, rate, lift } = particleAreaEffects[fields.effect];
    const [width, depth] = size;
    const areaRate = measureAreaRate(width, depth) * fields.density;
    return (
        <Views>
            <group position-y={lift + fields.height / 2}>
                <Emitter
                    effect={effect}
                    scale={[width, fields.height, depth]}
                    rateMultiplier={{
                        day: (rate.day ?? 1) * areaRate,
                        night: (rate.night ?? 1) * areaRate,
                        weather: rate.weather,
                    }}
                />
            </group>
        </Views>
    );
}

function ParticleAreaView({
    fields,
    placement,
}: MapObjectViewProps<
    typeof particleAreaFields,
    MapObjectPlacement.Rectangle
>) {
    return <AreaParticles size={placement.size} {...fields} />;
}

export const particleArea = defineMapObject("particle-area", {
    category: "nature",
    placement: MapObjectPlacement.Rectangle,
    icon: { glyph: "∴", color: "#d8ff6a" },
    help: "Fireflies, dust motes or falling leaves or petals filling the air over an area, each at its own hour.",
    fields: particleAreaFields,
    build: ({ fields, placement }) => {
        const [width, depth] = placement.size;
        const { lift } = particleAreaEffects[fields.effect];
        return {
            bounds: {
                size: [width, lift + fields.height, depth],
                offset: [0, (lift + fields.height) / 2, 0],
            },
        };
    },
    view: ParticleAreaView,
});
