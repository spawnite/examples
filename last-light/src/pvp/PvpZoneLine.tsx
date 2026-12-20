import { useRef } from "react";
import {
    readGameSeconds,
    TransformTrait,
    useCharacter,
    useWorldRead,
} from "@spawnite/engine";
import {
    dropPlaceTitles,
    notePlaceQuiet,
    postPlaceTitle,
    readTitleSeconds,
    TitleSource,
    TitleTone,
} from "../hud/placeTitle";
import { PlaceTitleView } from "../hud/PlaceTitleView";
import { isInClaimLightAt } from "./light";
import { isInPvpZone } from "./zone";

//  The place's title on crossing into the PvP zone past the wedge's line
//  of stones: its name as the map writes it, and that players hurt each
//  other there and a hit marks both, as the PvP page's rule says. It keeps
//  quiet in a claim's light, where no hit lands, and shows after the
//  Deep's where both cross at once. `PlaceTitleView` draws it.

/** The zone's name, as the map writes it, and its line. */
export const pvpZoneTitle = "PvP zone";
export const pvpZoneLine =
    "Players can hurt you here. A hit marks both for 30 s";

const pvpZoneTitles = {
    source: TitleSource.Pvp,
    title: pvpZoneTitle,
    line: pvpZoneLine,
    tone: TitleTone.Danger,
};

/** Seconds the title stays after a crossing, fades included, by the
 *  titles' one rule: it carries a sentence. */
export const pvpZoneLineSeconds = readTitleSeconds(pvpZoneTitles);

/** The zone's title for a few seconds after each crossing into the dark
 *  where player damage is on. */
export function PvpZoneLine() {
    const character = useCharacter();
    //  Whether the character stood where damage is on at the last read.
    const wasOnRef = useRef(false);
    useWorldRead((read) => {
        const at = character?.get(TransformTrait)?.position;
        const isOn = at ? isInPvpZone(at) : false;
        const isLit = !!at && isInClaimLightAt(read, at.x, at.z);
        if (isOn && !wasOnRef.current) {
            //  Crossed in a claim's light, its seconds run from the
            //  crossing, so it never shows late or holds the top unseen.
            const now = readGameSeconds(read);
            postPlaceTitle(
                read,
                pvpZoneTitles,
                now,
                isLit ? now + pvpZoneLineSeconds : undefined,
            );
        }
        //  Out of the zone, its title goes.
        if (!isOn && wasOnRef.current) dropPlaceTitles(read, TitleSource.Pvp);
        wasOnRef.current = isOn;
        //  In a claim's light no hit lands, so the title keeps quiet and
        //  another place's may show meanwhile.
        notePlaceQuiet(read, TitleSource.Pvp, isLit);
        return isLit;
    });
    return <PlaceTitleView source={TitleSource.Pvp} />;
}
