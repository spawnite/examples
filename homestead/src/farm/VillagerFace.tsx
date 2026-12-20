import {
    CharacterPreset,
    defineCharacterSheet,
    type CharacterSheet,
} from "../kits/diorama-village/characters";
import { CharacterPortrait } from "../kits/diorama-village";
import { handName } from "./farmJob";
import { HillHouse, hillHouseRules } from "./hill";
import { houseRules } from "./houses";
import { VillagerJob } from "./jobs";
import { handSeed } from "./NeighbourFigure";

/** The villager who holds `job`: their name, and the drawn character and
 *  seed their look is drawn from, as their house's rules give them, or
 *  Hazel's cottage for the farm's job and Isla's house for the mine's. */
export function readVillagerLook(job: VillagerJob) {
    if (job === VillagerJob.Farm)
        return {
            name: handName,
            preset: CharacterPreset.Villager,
            seed: handSeed,
        };
    const house =
        job === VillagerJob.Mine
            ? hillHouseRules[HillHouse.Carter]
            : [
                  ...Object.values(houseRules),
                  ...Object.values(hillHouseRules),
              ].find((rules) => rules.job === job);
    if (!house)
        throw new Error(
            `No house holds the ${job} job: give one its job in src/farm/houses.ts or src/farm/hill.ts.`,
        );
    return {
        name: house.villager,
        preset: (house.villagerKind ?? "villager") as CharacterPreset,
        seed: house.villagerSeed,
    };
}

//  Each drawn at its first face, as the request givers' are, so a job no
//  card shows yet loads no sheet with the page.
const faceSheets = new Map<VillagerJob, CharacterSheet>();

/** What `VillagerFace` takes. */
export interface VillagerFaceProps {
    job: VillagerJob;
    /** Its side in CSS pixels. @defaultValue `32` */
    size?: number;
    className?: string;
}

/** The head and shoulders of the villager who holds `job`, cut from the
 *  sheet they walk the farm in, which a screen reader reads as their
 *  name. */
export function VillagerFace({ job, size = 32, className }: VillagerFaceProps) {
    const look = readVillagerLook(job);
    let sheet = faceSheets.get(job);
    if (!sheet) {
        sheet = defineCharacterSheet({ preset: look.preset, seed: look.seed });
        faceSheets.set(job, sheet);
    }
    return (
        <CharacterPortrait
            sheet={sheet}
            label={look.name}
            size={size}
            className={className}
        />
    );
}
