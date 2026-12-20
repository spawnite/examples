import type {
    DetailLevel,
    ModelCollider,
    ModelMaterial,
} from "@spawnite/engine";
import { Burn } from "../deep/burn";
import {
    livingBirchLevels,
    livingBirchLowMaterial,
    livingBirchMaterial,
    livingBirchModel,
} from "../content/living-birch";
import { premiumTrunkMaterials } from "./premiumTrunkLooks";
import {
    isUnburntKind,
    liftedCrown,
    oldGrowth,
    PremiumTrunk,
    readBurntModel,
    readLivingKind,
    readStandCollider,
    readStandFile,
    TreeBurn,
} from "./standTrees";
import {
    foldPaintLevels,
    lowStandLevels,
    readBurntSpruce,
    readScorchedSpruce,
    standLevels,
} from "./treeLevels";

//  What the stand's trees wear on a page: their paints and levels, which
//  the dressing and the gathering's trees draw by. Apart from where each
//  tree stands (`standTrees.ts`), so the forest's worker plants with none
//  of the page's paints loaded.

/** What a stand model wears, the file it draws, the levels it draws by
 *  and its solid. */
export interface StandLookResult {
    file: string;
    material: ModelMaterial;
    levels: DetailLevel[];
    collider: ModelCollider;
}

/** Whether `name` is one of the Deep's premium trunks. */
const isPremiumTrunk = (name: string): name is PremiumTrunk =>
    name in premiumTrunkMaterials;

/** What a stand model wears and the levels it draws by, at the foliage's
 *  Low and below or above it, as `burn` left it: the old growth's paint
 *  for the old and the lifted crowns, the valley spruces' for the rest,
 *  a burnt model in its kind's paint over its own levels. A premium trunk
 *  wears its family's one material at every quality and burn, its near
 *  level alone, so its cue reads alike everywhere: about ten stand inside
 *  the Deep's fog end at once, about 60,000 triangles in the profile. */
export function readStandLook(
    name: string,
    low: boolean,
    burn = Burn.None,
): StandLookResult {
    //  The birch wears its family's one material at every burn, since it
    //  stands only inside the line, its far level past 50 m.
    if (name === livingBirchModel) {
        const material = low ? livingBirchLowMaterial : livingBirchMaterial;
        return {
            file: name,
            material,
            levels: livingBirchLevels(material),
            collider: readStandCollider(name),
        };
    }
    if (isPremiumTrunk(name))
        return {
            file: name,
            material: premiumTrunkMaterials[name],
            levels: [],
            collider: readStandCollider(name),
        };
    const kind = readLivingKind(name);
    const paintKind =
        kind === liftedCrown || oldGrowth.some((old) => old === kind)
            ? "old"
            : "valley";
    const file = readStandFile(name);
    const paint =
        file !== name
            ? readScorchedSpruce(paintKind)
            : readBurntSpruce(paintKind, burn);
    return {
        file,
        material: low ? paint.low : paint.near,
        levels: low ? lowStandLevels(file, paint) : standLevels(file, paint),
        collider: readStandCollider(name),
    };
}

/** What a stand file's copies wear in one set, whatever their burn: each
 *  paint `StandPaint` names as a variant, at every level, so a scorched
 *  crown keeps its rust and its trunk its char past each switch. */
export interface StandFileLookResult {
    file: string;
    variants: ModelMaterial[];
    levels: DetailLevel[];
    collider: ModelCollider;
}

/** What the stand file `file` wears at the foliage's Low and below or
 *  above it, by `StandPaint`, from `readStandLook`'s paints. */
export function readStandFileLook(
    file: string,
    low: boolean,
): StandFileLookResult {
    const looks = [
        readStandLook(file, low, Burn.None),
        readStandLook(file, low, Burn.Foot),
        ...(readLivingKind(file) === file &&
        !isPremiumTrunk(file) &&
        !isUnburntKind(file)
            ? [readStandLook(readBurntModel(file, TreeBurn.Scorch), low)]
            : []),
    ];
    return {
        file,
        variants: looks.map(({ material }) => material),
        levels: foldPaintLevels(looks.map(({ levels }) => levels)),
        collider: looks[0].collider,
    };
}
