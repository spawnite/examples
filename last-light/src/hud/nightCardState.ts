import {
    createQuery,
    readEach,
    readLocalPlayer,
    readPlayerId,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    firstNightLevel,
    isNightCardSeen,
    nightCardBeats,
    readCardSeconds,
} from "../night/nightCard";
import { nightTitle } from "../night/name";
import {
    isDefender,
    readWaveOpensAt,
    SiegeStage,
    SiegeTrait,
} from "../night/siege";
import { findPlayerGroup, GroupTrait } from "../group/group";
import { LanternTrait } from "../lantern/lantern";
import { isPineSiege } from "../pine/eventTrait";

//  What the card before the first wave shows on this page: its words, and
//  how many of its parts stand at the night's clock.

/** The card's words: the night's name, and its lines in the order they come in, at the player's own home's rise.
 *  `elsewhere` holds the lines that change for a helper at another
 *  group's home, and `noRise` the last line where the night raises no
 *  lantern of the player's, as on a replay. */
export const nightCardWords = {
    title: nightTitle,
    lines: [
        "The dark has come into your home, and the Ashen with it.",
        "They come for your lantern's flame. Shoot them down.",
        "Walk over the embers they drop to feed the flame.",
        "Keep it burning until the night lifts, and your lantern reaches level 2.",
    ],
    elsewhere: [
        "The dark has come into this home, and the Ashen with it.",
        "They come for its lantern's flame. Shoot them down.",
    ],
    noRise: "Keep it burning until the night lifts.",
} as const;

const [ownArrival, ownTarget, embersLine] = nightCardWords.lines;
const [elsewhereArrival, elsewhereTarget] = nightCardWords.elsewhere;

/** The card's four lines for a defender at its own home or not, on a
 *  night that raises that home's lantern or not. One array each, so a
 *  page's read keeps its value between frames. */
const cardLines = {
    ownRise: nightCardWords.lines,
    own: [ownArrival, ownTarget, embersLine, nightCardWords.noRise],
    elsewhere: [
        elsewhereArrival,
        elsewhereTarget,
        embersLine,
        nightCardWords.noRise,
    ],
} as const;

/** How far the card stands: the title with `lines` of its four `words`,
 *  or going out. */
export interface NightCardState {
    words: readonly string[];
    lines: number;
    isLeaving: boolean;
}

const sieges = createQuery(SiegeTrait);

/** The first night in its lead that the page's player defends and has
 *  not seen the card of, with the player's account, or null. */
function findOwedNight(
    world: World,
): { siege: Entity; account: string } | null {
    const player = readLocalPlayer(world);
    if (!player || isNightCardSeen(player)) return null;
    const account = readPlayerId(player);
    let found = null as Entity | null;
    readEach(world, sieges, ([record], siege) => {
        if (
            found ||
            record.stage !== SiegeStage.Ready ||
            record.level !== firstNightLevel ||
            isPineSiege(siege) ||
            !isDefender(siege, account)
        )
            return;
        found = siege;
    });
    return found && { siege: found, account };
}

/** Whether the card holds this page's lead, from the bell to the first
 *  wave, the title's wait and the fade after it included, so the lead's
 *  other lines keep away for all of it. */
export const isNightCardLead = (world: World) => findOwedNight(world) !== null;

/** The card on this page now, or null: the page's player defends a first
 *  night in its lead and has not seen the card. Read from the night's
 *  own clock, so every defender's page meets each line together. */
export function readNightCardState(world: World): NightCardState | null {
    const owed = findOwedNight(world);
    const record = owed?.siege.get(SiegeTrait);
    if (!owed || !record) return null;
    const seconds = readCardSeconds(world, readWaveOpensAt(world, record));
    if (seconds < nightCardBeats.title || seconds >= nightCardBeats.outTo)
        return null;
    const group = record.lantern?.get(LanternTrait)?.group;
    const isOwn = !!group && group === findPlayerGroup(world, owed.account);
    const isRise =
        record.level > (group?.get(GroupTrait)?.level ?? record.level);
    return {
        words: !isOwn
            ? cardLines.elsewhere
            : isRise
              ? cardLines.ownRise
              : cardLines.own,
        lines: nightCardBeats.lines.filter((at) => seconds >= at).length,
        isLeaving: seconds >= nightCardBeats.outFrom,
    };
}
