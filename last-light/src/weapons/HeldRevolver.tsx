import { useModel } from "@spawnite/engine";
import {
    propMaterials,
    revolverTiers,
    type RevolverTier,
} from "../forest/propMaterials";
import { readFinishedGunProp } from "./gunFinishes";
import { GunFamily } from "./gunFamily";
import { GunFinish, readPartLining } from "./gunFinish";
import { WeaponId, weaponIds } from "./arms";
import { revolverModel, type GunModelPart } from "./gunModels";
import {
    createRoundGeometries,
    HeldModel,
    Round,
    type GunParts,
} from "./heldParts";
import models from "../models.json";

//  Under the loading screen, so the first draw waits on no file.
useModel.preload(models[revolverModel.frame.model].path);
useModel.preload(models[revolverModel.barrelAssembly.model].path);
useModel.preload(models[revolverModel.hammer.model].path);

/** A .45 round drawn 12% over its size, as the revolver is: its case's
 *  length and radius and its bullet's length, in metres. */
const round = { case: 0.0365, radius: 0.0068, bullet: 0.011 };
const roundGeometries = createRoundGeometries(round);

/** Each refit's look by its gun: none for the first tier and the double
 *  action, which wear the registered materials. */
const tiers: Partial<Record<WeaponId, RevolverTier>> = {
    [WeaponId.BlackwoodRevolver]: revolverTiers.blackwood,
    [WeaponId.HeartwoodRevolver]: revolverTiers.heartwood,
};

/** Each refit's own parts, which `models/guns_kit.py` builds to the tier
 *  sheet on the art page: on the break where they swing with it, else on
 *  the frame. A refit draws its own and every tier's below it. */
const refitParts: readonly { from: WeaponId; parts: GunModelPart[] }[] = [
    {
        from: WeaponId.DoubleActionRevolver,
        parts: [
            { model: "revolver-double-action", at: revolverModel.frame.at },
            {
                model: "revolver-double-action-break",
                at: revolverModel.barrelAssembly.at,
            },
        ],
    },
    {
        from: WeaponId.BlackwoodRevolver,
        parts: [
            {
                model: "revolver-blackwood-break",
                at: revolverModel.barrelAssembly.at,
            },
        ],
    },
    {
        from: WeaponId.HeartwoodRevolver,
        parts: [
            {
                model: "revolver-heartwood-break",
                at: revolverModel.barrelAssembly.at,
            },
        ],
    },
];

for (const { parts } of refitParts)
    for (const part of parts) useModel.preload(models[part.model].path);

/** The refits' parts `gun` draws, its own last. */
export function readRevolverRefits(gun: WeaponId): GunModelPart[] {
    const rank = weaponIds.indexOf(gun);
    return refitParts
        .filter(({ from }) => weaponIds.indexOf(from) <= rank)
        .flatMap(({ parts }) => parts);
}

/** Whether `part` swings with the break. */
const isOnBreak = (part: GunModelPart) =>
    part.at === revolverModel.barrelAssembly.at;

/** What `part` wears in `finish` over `tierMaterial`, its tier's
 *  material, or its registered one where the tier gives none. */
function readPartMaterial(
    part: GunModelPart,
    finish: GunFinish,
    tierMaterial: RevolverTier["frame"] | undefined,
) {
    return readFinishedGunProp(
        tierMaterial ?? propMaterials[part.model],
        finish,
        {
            family: GunFamily.Revolver,
            at: part.at,
            ...readPartLining(GunFamily.Revolver, part),
        },
    );
}

/** A top-break revolver of any tier: its frame and black grip in the
 *  hand, the grip at the origin, the barrel and cylinder on the hinge,
 *  which the view turns down through a reload, and the hammer on its pin,
 *  which it turns back to cock. A refit adds its parts and every lower
 *  tier's, and glows brighter at its seam and in its recesses. The round
 *  the left hand loads rides in its pinch, hidden until the view shows
 *  it. `instanced` draws each part in the page's instanced draws, which
 *  place each copy where its group stands as they draw, so the hinge and
 *  the hammer keep turning. `finish` dresses every part over its tier's
 *  look. */
export function HeldRevolver({
    gun,
    parts,
    instanced = false,
    finish = GunFinish.Plain,
}: {
    gun: WeaponId;
    parts: GunParts;
    instanced?: boolean;
    finish?: GunFinish;
}) {
    const tier = tiers[gun];
    const refits = readRevolverRefits(gun);
    return (
        <group>
            <HeldModel
                name={revolverModel.frame.model}
                material={readPartMaterial(
                    revolverModel.frame,
                    finish,
                    tier?.frame,
                )}
                instanced={instanced}
            />
            {refits
                .filter((part) => !isOnBreak(part))
                .map((part) => (
                    <HeldModel
                        key={part.model}
                        name={part.model}
                        material={readPartMaterial(part, finish, tier?.frame)}
                        instanced={instanced}
                    />
                ))}
            <group
                ref={(group) => void (parts.hammer = group)}
                position={[...revolverModel.hammer.at]}
            >
                <HeldModel
                    name={revolverModel.hammer.model}
                    material={readPartMaterial(
                        revolverModel.hammer,
                        finish,
                        undefined,
                    )}
                    instanced={instanced}
                />
            </group>
            <group
                ref={(group) => void (parts.hinge = group)}
                position={[...revolverModel.barrelAssembly.at]}
            >
                <HeldModel
                    name={revolverModel.barrelAssembly.model}
                    material={readPartMaterial(
                        revolverModel.barrelAssembly,
                        finish,
                        tier?.break,
                    )}
                    instanced={instanced}
                />
                {refits.filter(isOnBreak).map((part) => (
                    <HeldModel
                        key={part.model}
                        name={part.model}
                        material={readPartMaterial(part, finish, tier?.break)}
                        instanced={instanced}
                    />
                ))}
            </group>
            <group ref={(group) => void (parts.round = group)} visible={false}>
                <Round round={round} geometries={roundGeometries} />
            </group>
        </group>
    );
}
