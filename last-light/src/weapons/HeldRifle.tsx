import type { Group } from "three";
import type { Triple } from "./gunKeys";
import { useModel } from "@spawnite/engine";
import { weaponData } from "./arms";
import { rifleModel } from "./gunModels";
import {
    Block,
    createRoundGeometries,
    HeldModel,
    materials,
    Round,
    type GunParts,
} from "./heldParts";
import models from "../models.json";
import { propMaterials, readLongGunProp } from "../forest/propMaterials";
import { readFinishedGunProp } from "./gunFinishes";
import { GunFamily } from "./gunFamily";
import { GunFinish, readPartLining } from "./gunFinish";
import {
    readFittedParts,
    rifleParts,
    rifleFits,
    type LongGun,
} from "./rifleFits";

//  Under the loading screen, so the first draw waits on no file.
for (const part of rifleParts)
    useModel.preload(models[rifleModel[part].model].path);
useModel.preload(models[rifleModel.body.model].path);
useModel.preload(models[rifleModel.bolt.model].path);

/** The long gun at its tier: the single shot's body, the grip at the
 *  origin, the bolt on its pivot on the bore, which the view turns and
 *  runs back, and every part the tier's refits added, its seam as bright
 *  as the tier burns it. `instanced` draws each part in the page's
 *  instanced draws, which place the bolt where its group stands.
 *  `finish` dresses every part over its tier's look: the body and the
 *  heavy barrel carry the Ember Line's line, the bolt and the refits'
 *  fittings over them none. */
export function HeldRifle({
    parts,
    gun,
    instanced = false,
    finish = GunFinish.Plain,
}: {
    parts: GunParts;
    gun: LongGun;
    instanced?: boolean;
    finish?: GunFinish;
}) {
    const fit = rifleFits[gun];
    const tier = readLongGunProp(fit.seam);
    const dress = (
        part: "body" | "bolt" | (typeof rifleParts)[number],
        base = tier,
    ) =>
        readFinishedGunProp(base, finish, {
            family: GunFamily.Rifle,
            at: rifleModel[part].at,
            ...readPartLining(GunFamily.Rifle, rifleModel[part]),
        });
    return (
        <group>
            <HeldModel
                name={rifleModel.body.model}
                material={dress("body")}
                instanced={instanced}
            />
            <group
                ref={(group) => void (parts.bolt = group)}
                position={[...rifleModel.bolt.at]}
            >
                <HeldModel
                    name={rifleModel.bolt.model}
                    material={dress(
                        "bolt",
                        propMaterials[rifleModel.bolt.model],
                    )}
                    instanced={instanced}
                />
            </group>
            <group ref={(group) => void (parts.clip = group)} visible={false}>
                <CarriedRounds count={weaponData[gun].rounds.magazine} />
            </group>
            {readFittedParts(gun).map((part) => (
                <group key={part} position={[...rifleModel[part].at]}>
                    <HeldModel
                        name={rifleModel[part].model}
                        material={dress(part)}
                        instanced={instanced}
                    />
                </group>
            ))}
        </group>
    );
}

/** A round's case and bullet, along the bore: metres of its case's
 *  length and radius, its bullet's length, and the step between rounds
 *  stacked in a stripper clip, as `rifleModel.rounds` stacks them. A
 *  7.62 mm round drawn 12% over its size, as the revolver is, so it reads
 *  at the shoulder camera's distance, its case shortened to fit the
 *  receiver's 66 mm opening. */
const round = {
    case: rifleModel.rounds.caseLength,
    radius: 0.007,
    bullet: 0.02,
    step: rifleModel.rounds.step,
};
/** The top round's middle off the hand's point, under the thumb, with
 *  the hand beside the receiver. */
const [topX, topY, topZ] = rifleModel.rounds.fromHand;

const roundGeometries = createRoundGeometries(round);

/** The rounds the right hand carries, a stripper clip of the magazine's
 *  `count` or the top-up's one, stacked down from the hand's point along
 *  the bore, the bullets ahead. The view shows the first `n` and the
 *  clip's strip with more than one, by each child's `userData.round`. */
function CarriedRounds({ count }: { count: number }) {
    const span = (count - 1) * round.step;
    return (
        <>
            {Array.from({ length: count }, (_, index) => (
                <group
                    key={index}
                    userData={{ round: index }}
                    position={[topX, topY - index * round.step, topZ]}
                >
                    <Round round={round} geometries={roundGeometries} />
                </group>
            ))}
            <group userData={{ strip: true }} position={[topX, topY, topZ]}>
                <Block
                    size={[0.014, span + 0.012, 0.003]}
                    at={[0, -span / 2, round.case / 2 + 0.0015]}
                    material={materials.jacket}
                />
            </group>
        </>
    );
}

/** Shows the first `rounds` of the carried rounds, and the clip's strip
 *  while it holds more than one or stands at `seat`, its top round's
 *  middle seated in the guide, in the gun's axes, as the clip group's
 *  position is. */
export function showCarriedRounds(
    clip: Group,
    rounds: number,
    seat: Triple | null = null,
) {
    clip.visible = rounds > 0 || seat !== null;
    for (const child of clip.children) {
        const index = child.userData.round as number | undefined;
        if (index !== undefined) {
            child.visible = index < rounds;
            continue;
        }
        child.visible = rounds > 1 || seat !== null;
        if (seat) child.position.set(...seat).sub(clip.position);
        else child.position.set(topX, topY, topZ);
    }
}
