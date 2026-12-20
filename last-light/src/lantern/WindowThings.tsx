import { Icon, Text } from "@spawnite/engine";
import {
    Material,
    materialNames,
    type Materials,
} from "../gathering/resources";
import { ItemPicture } from "../items/ItemPicture";
import type { WindowNeed } from "./windowState";

//  The things the lantern's window counts, drawn: a picture on a card or in
//  a spot, and an amount in a line.

/** The spark's picture, and each material's own, which loads over its
 *  glyph. */
export function ThingPicture({
    item,
    className,
}: {
    item: Exclude<WindowNeed["key"], "boost">;
    className: string;
}) {
    return (
        <ItemPicture
            item={item}
            flat={item === "spark" ? "star" : materialNames[item].icon}
            glyphClassName={className}
            pictureClassName={className}
        />
    );
}

/** An ember's picture beside an amount of embers, such as a pay or a
 *  price, the same picture as the ember's card and the bag's bank. */
export const EmberPicture = () => (
    <ItemPicture
        item={Material.Ember}
        flat={materialNames[Material.Ember].icon}
        glyphClassName="ll-lw-glyph ll-ember"
        pictureClassName="ll-lw-picture"
    />
);

/** The check a full card or a chosen one carries. */
export const Check = () => (
    <Icon name="check" className="ll-lw-check text-current" />
);

/** Counts of materials in a line, each before its glyph: an ember's in the
 *  lantern's amber, and `sign` before each, such as a loss's minus. */
export function Amounts({
    amounts,
    sign = "",
}: {
    amounts: Materials;
    sign?: string;
}) {
    return (Object.entries(amounts) as [Material, number][])
        .filter(([, count]) => count > 0)
        .map(([material, count]) => (
            <Text
                key={material}
                className="ll-lw-amount"
                aria-label={`${sign}${count} ${materialNames[material].displayName.toLowerCase()}`}
            >
                {sign}
                {count}
                <ItemPicture
                    item={material}
                    flat={materialNames[material].icon}
                    glyphClassName={
                        material === Material.Ember
                            ? "ll-lw-glyph ll-ember"
                            : "ll-lw-glyph"
                    }
                    pictureClassName="ll-lw-picture"
                />
            </Text>
        ));
}
