import { pickup, rockCrack } from "@spawnite/assets/sounds";
import { preloadSound } from "@spawnite/engine";
import { dummySounds } from "../combat/components/Hayknot";
import { longRailSounds } from "../combat/components/LongRail";
import { scarecrowBossSounds } from "../combat/components/ScarecrowBoss";
import { snapPeaSounds } from "../combat/components/SnapPea";
import { comboSounds } from "../combat/views/Combo";
import { hitSounds } from "../combat/views/HitFeel";
import { swingSounds } from "../combat/views/Swordplay";
import { surfaceSounds } from "../combat/views/WorldMarks";

//  Heard before the sword: a good gathered, and a tree or a rock struck.
preloadSound([pickup, rockCrack]);

/** Every sound of a fight, which nothing plays before the sword is made.
 *  The preloads of the maps where the sword fights start them. */
export const fightSounds: readonly string[] = [
    ...swingSounds,
    ...hitSounds,
    ...surfaceSounds,
    ...comboSounds,
    ...snapPeaSounds,
    ...dummySounds,
    ...longRailSounds,
    ...scarecrowBossSounds,
];
