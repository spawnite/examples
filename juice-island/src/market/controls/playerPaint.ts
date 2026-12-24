import { registerModel } from "@spawnite/engine";
import { Color, type Material, type MeshStandardMaterial } from "three";
import { attribute, float, mix, smoothstep, uniform } from "three/tsl";
import type { Node } from "three/webgpu";
import { playerModel } from "../../models";
import { azure, playerColours, type PlayerColour } from "./marketColour";

const paintedModels = new Map<string, string>();

/** The player's body with its shirt and hat band in `colour`, or null for
 *  the azure they already are. */
export function findPaintedModel(colour: string) {
    return paintedModels.get(colour) ?? null;
}

// The body is one mesh painted on its corners, so no material of its file
// names the shirt. Its azure is the only paint far bluer than it is red.
function paintShirt(original: Material, colour: PlayerColour) {
    const material = (original as MeshStandardMaterial).clone();
    // A uniform, so every colour draws with one compiled shader.
    const shirt = uniform(new Color(colour));
    const paint = attribute("color", "vec3") as unknown as Node<"vec3">;
    const blue = new Color(azure).b;
    const share = smoothstep(0.35, 0.6, paint.z.sub(paint.x));
    const shade = paint.z.div(float(blue));
    material.vertexColors = false;
    Object.assign(material, {
        colorNode: mix(paint, shirt.mul(shade), share),
    });
    return material;
}

for (const colour of playerColours) {
    if (colour === azure) continue;
    const name = `player-${colour.slice(1)}`;
    // One material for each colour, however many times its body mounts.
    let painted: Material | undefined;
    registerModel(name, {
        ...playerModel,
        material: (original) => (painted ??= paintShirt(original, colour)),
    });
    paintedModels.set(colour, name);
}
