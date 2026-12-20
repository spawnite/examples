import { type Material, Texture } from "three";
import type { ModelMaterial } from "@spawnite/engine";

/** A material's fields that say nothing of what it draws. */
const unkeyedFields = new Set(["uuid", "id", "version", "_listeners"]);

/** What `original` draws, as one string: each field by its value, a
 *  texture by its identity, which the engine's loader shares across files
 *  for one image and sampler. */
const readOriginalKey = (original: Material) =>
    Object.entries(original)
        .filter(([field]) => !unkeyedFields.has(field))
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([field, value]: [string, unknown]) => {
            if (value instanceof Texture) return `${field} texture ${value.id}`;
            const numbers = (value as { toArray?: () => number[] } | null)
                ?.toArray;
            return `${field} ${typeof numbers === "function" ? numbers.call(value).join(",") : JSON.stringify(value)}`;
        })
        .join("; ");

/** `dress`, asked once for every file's equal original: each file loads
 *  its own copy of one material, such as each spruce's bark or both
 *  chests' oak, and the engine draws the copies of one paint as one merged
 *  object, and refreshes one program for them, only where they wear one
 *  material. */
export const shareEqualOriginals = (dress: ModelMaterial): ModelMaterial => {
    const byKey = new Map<string, Material>();
    return (original) => {
        const key = readOriginalKey(original);
        let worn = byKey.get(key);
        if (!worn) byKey.set(key, (worn = dress(original)));
        return worn;
    };
};
