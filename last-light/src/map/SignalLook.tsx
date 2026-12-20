import {
    Button,
    ButtonVariant,
    TransformTrait,
    useCharacter,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import {
    measureLength,
    readLocalPlayer,
    readUnixSeconds,
    sendCommand,
    type World,
} from "@spawnite/engine/core";
import { formatClock } from "../hud/clock";
import { markActionClass, signalColor } from "./MarkCard";
import { readLandmarkSites, type LandmarkSite } from "../landmarks/sites";
import {
    isSignalSite,
    readLiveSignals,
    readSignalWait,
    signalReach,
    signals,
} from "./signals.plugin";
import { useLandmarkSites } from "../landmarks/useLandmarkSites";

//  How a signal reads on the page: the action the map's card and the
//  tracker's card carry for a site, and the mark every map and compass
//  draws at a signalled site. Its flare's orange stands apart from the
//  Pine event's red and the pings' gold, red and blue.

export { signalColor };
/** Its class, for a mark drawn in `currentColor`. */
export const signalTextClass = "text-[#ff9b3d]";

/** What a site's signal action shows: its words and whether it presses. */
export interface SignalActionLook {
    label: string;
    isDisabled: boolean;
}

/** What the action reads: whether the reader stands at the site, the
 *  second it is, and the second the reader may signal again. */
export interface SignalActionOptions {
    isAtSite: boolean;
    nowSeconds: number;
    waitUntilSeconds: number;
}

/** The action's look: the wait's countdown first, then the reach, then
 *  the press. The room judges the place alone, so a knocked-out player
 *  at the site may press it. */
export function describeSignalAction({
    isAtSite,
    nowSeconds,
    waitUntilSeconds,
}: SignalActionOptions): SignalActionLook {
    if (nowSeconds < waitUntilSeconds)
        return {
            label: `Signal again in ${formatClock(waitUntilSeconds - nowSeconds)}`,
            isDisabled: true,
        };
    if (!isAtSite)
        return { label: "Stand at the site to signal", isDisabled: true };
    return { label: "Signal for help", isDisabled: false };
}

/** The line a signalled site's card carries while its mark shows, `left`
 *  its countdown. */
export function describeSignalState(left: string) {
    return `Help called, ${left} left`;
}

/** A shown signal: its site's place and glyph's kind, and its countdown. */
export interface ShownSignal {
    site: LandmarkSite;
    left: string;
}

/** The signals `world` shows at its second, each its site's id and its
 *  countdown, as plain records `useWorldRead` compares by value. */
function readShownSignals(world: World) {
    const now = readUnixSeconds(world);
    return readLiveSignals(world).map((signal) => ({
        site: signal.site,
        left: formatClock(signal.endsAtSeconds - now),
    }));
}

/** The signals the page shows, each with its site and its countdown. */
export function useShownSignals(): ShownSignal[] {
    const shown = useWorldRead(readShownSignals);
    const sites = useLandmarkSites();
    return shown.flatMap(({ site: id, left }) => {
        const site = sites.find((each) => each.id === id);
        return site ? [{ site, left }] : [];
    });
}

/** The action a card carries for `site` read from `reader`, or null for a
 *  site no signal names; pressing it sends the signal. */
export function useSignalAction(
    site: LandmarkSite,
    reader: { x: number; z: number } | null,
) {
    const world = useWorld();
    const look = useWorldRead((read) => {
        if (!isSignalSite(site)) return null;
        const player = readLocalPlayer(read);
        return describeSignalAction({
            isAtSite:
                !!reader &&
                measureLength(
                    reader.x - site.middle.x,
                    reader.z - site.middle.z,
                ) <= signalReach,
            nowSeconds: readUnixSeconds(read),
            waitUntilSeconds: player ? readSignalWait(player) : 0,
        });
    });
    if (!look) return null;
    return {
        ...look,
        onPress: () =>
            void sendCommand(world, signals.commands.signal, { site: site.id }),
    };
}

/** The ids of each of `sites` a player at `at` can signal from, more than
 *  one where their reaches meet. */
export function listSignalSiteIdsAt(
    sites: readonly LandmarkSite[],
    at: { x: number; z: number },
): string[] {
    return sites
        .filter(
            (site) =>
                isSignalSite(site) &&
                measureLength(at.x - site.middle.x, at.z - site.middle.z) <=
                    signalReach,
        )
        .map((site) => site.id);
}

/** The ids of every signal site the local character stands at. */
export function useSignalSiteIdsHere(): readonly string[] {
    const character = useCharacter();
    return useWorldRead((read) => {
        const at = character?.get(TransformTrait)?.position;
        return at ? listSignalSiteIdsAt(readLandmarkSites(read), at) : [];
    });
}

/** The signal's button for the tracker's card at `site`, which shows only
 *  while the reader stands at it. The card is picked twice a second, so
 *  the button reads the reader's reach live: it never offers a signal the
 *  room would refuse. */
export function SignalButton({ site }: { site: LandmarkSite }) {
    const action = useSignalAction(site, site.middle);
    const isHere = useSignalSiteIdsHere().includes(site.id);
    if (!action || !isHere) return null;
    return (
        <Button
            variant={ButtonVariant.Plain}
            onPress={action.onPress}
            disabled={action.isDisabled}
            className={markActionClass}
        >
            {action.label}
        </Button>
    );
}
