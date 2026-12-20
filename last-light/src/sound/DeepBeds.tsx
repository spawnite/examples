import { AmbienceZone } from "@spawnite/engine";
import { lanternWarmth, nightCrickets } from "@spawnite/assets/sounds";
import { Band } from "../gathering/bands";
import { bandBeds, readBedBand } from "./beds";
import { ShotAcoustics } from "./acoustics";

//  The world's beds as the engine's ambience zones: the woods' crickets
//  under everything, one bed for each band past the line, and a claim's
//  warm bed inside its light above them all. The crickets' zone names the
//  bowl's acoustics open and each band's the wood's, so a shot's tail
//  answers where the player stands; a claim's names none. A bed follows what the
//  player's camera follows, the player's character, so a shoulder camera
//  swinging over the line changes nothing.

/** The woods' crickets, low, beneath every other bed, so the walk from a
 *  claim's light to the line is never silent: about -50 dBFS RMS from the
 *  file's -33.8, a first play found 0.35 too loud. An estimate to tune by
 *  ear. */
const woodsVolume = 0.15;
/** Seconds a band's bed takes to rise and fall as the player crosses its
 *  edge: slower than the engine's 2, so a walk over a band's edge drifts
 *  from one wood into the next. Estimates to tune by ear. */
const bandFadeSeconds = 3;
/** Seconds the edge's bed takes to rise as the player crosses the line,
 *  and the crickets to fall: the woods go quiet at once and the Deep's
 *  wind is whole within the first second, so the crossing is heard as it
 *  happens. Insects falling silent before danger is the survival genre's
 *  tell (from memory). Estimates to tune by ear. */
const lineFadeInSeconds = 1;
const woodsFadeOutSeconds = 0.4;
/** A claim's bed: above every band, quick to rise as the player steps into
 *  the light and slow to fall as the player leaves it, at about -44 dBFS
 *  RMS from the file's -30.8. Estimates. */
const claimPriority = 10;
const claimVolume = 0.22;
const claimFadeInSeconds = 1.5;
const claimFadeOutSeconds = 3;

/** The woods' bed and each band's, for the whole world. Mount it once on
 *  the page. */
export function DeepBeds() {
    return (
        <>
            <AmbienceZone
                url={nightCrickets}
                global
                priority={-1}
                volume={woodsVolume}
                acoustics={ShotAcoustics.Open}
                fadeOutSeconds={woodsFadeOutSeconds}
            />
            {bandBeds.map(({ band, url, volume }) => (
                <AmbienceZone
                    key={band}
                    url={url}
                    volume={volume}
                    fadeInSeconds={
                        band === Band.First
                            ? lineFadeInSeconds
                            : bandFadeSeconds
                    }
                    fadeOutSeconds={bandFadeSeconds}
                    acoustics={ShotAcoustics.Forest}
                    contains={(position) => readBedBand(position) === band}
                />
            ))}
        </>
    );
}

export interface ClaimBedProps {
    /** Where the lantern stands. */
    at: { x: number; z: number };
    /** Metres of the claim's light. */
    radius: number;
    /** Whether the lantern burns: a dry tank puts it out. */
    isLit: boolean;
}

/** A claim's warm bed within its light, while its lantern burns. The light
 *  is a disc on the ground, as the rules read it, so the zone tests the
 *  ground's distance and a jump or a slope never leaves it. */
export function ClaimBed({ at, radius, isLit }: ClaimBedProps) {
    if (!isLit) return null;
    return (
        <AmbienceZone
            url={lanternWarmth}
            contains={(position) =>
                Math.hypot(position.x - at.x, position.z - at.z) <= radius
            }
            priority={claimPriority}
            volume={claimVolume}
            fadeInSeconds={claimFadeInSeconds}
            fadeOutSeconds={claimFadeOutSeconds}
        />
    );
}
