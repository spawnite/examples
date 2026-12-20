import {
    defineMapObject,
    GodRays,
    MapObjectPlacement,
    type MapObjectViewProps,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { AreaParticles, ParticleAreaEffect } from "./particleArea";

const metres = (fallback: number, help: string) =>
    z
        ._default(z.number().check(z.gt(0), z.lte(40)), fallback)
        .check(z.describe(help));

//  The engine's shafts take Luminati's numbers when left out: one shaft to
//  90 square metres, 1 to 6, 11 to 17 m long and 1.4 to 3.4 m wide at the
//  foot. The look's `godRays.intensity` sets how bright every area's are.
export const godRaysFields = z
    .strictObject({
        count: z
            ._default(z.nullable(z.int().check(z.gte(0), z.lte(12))), null)
            .check(
                z.describe(
                    "How many shafts stand in the area, 0 for none. Null: one to 90 square metres, 1 to 6.",
                ),
            ),
        minLength: metres(
            11,
            "The shortest a shaft runs toward the sun, in metres.",
        ),
        maxLength: metres(
            17,
            "The longest a shaft runs toward the sun, in metres.",
        ),
        minWidth: metres(1.4, "The narrowest a shaft's foot is, in metres."),
        maxWidth: metres(3.4, "The widest a shaft's foot is, in metres."),
        motes: z
            ._default(z.boolean(), true)
            .check(
                z.describe(
                    "Dust motes drifting in the light by day, gone by night and thinned by the weather's dust.",
                ),
            ),
    })
    .check(
        z.refine((fields) => fields.minLength <= fields.maxLength, {
            message: "minLength must not pass maxLength",
            path: ["minLength"],
        }),
        z.refine((fields) => fields.minWidth <= fields.maxWidth, {
            message: "minWidth must not pass maxWidth",
            path: ["minWidth"],
        }),
    );

//  The motes hang in the shafts' lower reach, where the camera meets
//  them; the shafts run 11 to 17 m.
export const godRayMotes = { height: 4 };

function GodRaysView({
    fields,
    seed,
    placement,
}: MapObjectViewProps<typeof godRaysFields, MapObjectPlacement.Rectangle>) {
    const { count, motes, ...lengths } = fields;
    return (
        <>
            <GodRays
                size={placement.size}
                seed={seed}
                {...(count !== null && { count })}
                {...lengths}
            />
            {motes && (
                <AreaParticles
                    size={placement.size}
                    effect={ParticleAreaEffect.DustMotes}
                    height={godRayMotes.height}
                />
            )}
        </>
    );
}

export const godRays = defineMapObject("god-rays", {
    category: "lights",
    placement: MapObjectPlacement.Rectangle,
    icon: { glyph: "⟋", color: "#fff1d8" },
    help: "Shafts of sunlight standing in an area, leaning toward the low sun.",
    fields: godRaysFields,
    build: ({ fields, placement }) => {
        //  A shaft leans toward the sun, whichever way it stands, and turns
        //  its width to the camera, which may tip its foot's corners below
        //  the area: its length and half its width on every side and up,
        //  half its width down.
        const [width, depth] = placement.size;
        const across = fields.maxWidth / 2;
        const reach = fields.maxLength + across;
        return {
            bounds: {
                size: [width + reach * 2, reach + across, depth + reach * 2],
                offset: [0, (reach - across) / 2, 0],
            },
        };
    },
    view: GodRaysView,
});
