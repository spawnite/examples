import {
    box,
    colorField,
    defineMapObject,
    type MapObjectViewProps,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { iron, Lantern } from "./lantern";

/** Where a lamppost's lantern hangs: from an arm, or on its top. */
export enum LamppostStyle {
    Arm = "arm",
    Top = "top",
}

export const lamppostFields = z.strictObject({
    style: z
        ._default(z.enum(LamppostStyle), LamppostStyle.Arm)
        .check(
            z.describe(
                "The lantern hangs from an arm over the front, or sits on the post's top.",
            ),
        ),
    lightColor: colorField({ default: "#ffb46b" }).check(
        z.describe("The colour of the lamp's light and of its glass's glow."),
    ),
    swing: z
        ._default(z.boolean(), true)
        .check(
            z.describe(
                "An arm's lantern swings a little on its hook; a lantern on the top stands still.",
            ),
        ),
});

//  Luminati's lamppost: its lantern 2.75 m up at 12 over 9 m, flickering
//  0.2, a lamppost's priority of 2 in the pool. Unity's and Godot's lights
//  take the same colour, intensity and range; the kit keeps the latter two
//  in source, where a creator changes them.
const post = { height: 2.6, lantern: 2.75 };

function LamppostView({
    fields,
    seed,
}: MapObjectViewProps<typeof lamppostFields>) {
    const isArm = fields.style === LamppostStyle.Arm;
    return (
        <group>
            <mesh position-y={0.12} material={iron} castShadow>
                <boxGeometry args={[0.3, 0.24, 0.3]} />
            </mesh>
            <mesh position-y={post.height / 2} material={iron} castShadow>
                <boxGeometry args={[0.12, post.height, 0.12]} />
            </mesh>
            <mesh position-y={1.1} material={iron}>
                <boxGeometry args={[0.18, 0.08, 0.18]} />
            </mesh>
            {isArm && (
                <mesh
                    position={[0, post.height + 0.1, 0.25]}
                    material={iron}
                    castShadow
                >
                    <boxGeometry args={[0.07, 0.07, 0.56]} />
                </mesh>
            )}
            {/*  Luminati's 12 over 9 m lights the ground at about 1.3 under
                 three's decay of 2, barely over the moon, so the pool is
                 30 over 12 m to read on the cobbles as the reference's. */}
            <Lantern
                position={
                    isArm
                        ? [0, post.lantern - 0.15, 0.5]
                        : [0, post.lantern + 0.05, 0]
                }
                swingSeed={isArm && fields.swing ? seed : undefined}
                light={{
                    color: fields.lightColor,
                    intensity: 30,
                    distance: 12,
                    flicker: 0.2,
                    priority: 2,
                }}
            />
        </group>
    );
}

export const lamppost = defineMapObject("lamppost", {
    category: "lights",
    icon: { glyph: "✦", color: "#ffb46b" },
    scales: false,
    help: "An iron lamppost whose lantern lights at dusk.",
    fields: lamppostFields,
    build: () => ({
        collider: {
            shape: box({ size: [0.24, 2.8, 0.24] }),
            offset: [0, 1.4, 0],
        },
        bounds: { size: [0.4, 3.1, 0.9], offset: [0, 1.55, 0.2] },
    }),
    view: LamppostView,
});
