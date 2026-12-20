import { Text, WarmHud } from "@spawnite/engine";
import { boardColumns, BoardColumn } from "../board/rules";
import { BoardFight } from "../board/traits";
import { Material } from "../gathering/resources";
import { PineEnd } from "../pine/eventTrait";
import { CacheShare } from "../pine/pay";
import { NightRole } from "../night/record";
import type { NightResultRecord } from "../night/result";
import { SiegeLoss, SiegeStage, type SiegeEndStage } from "../night/siege";
import { composeResultCard, type ResultFacts } from "./resultCard";
import { ResultCardView } from "./ResultCardView";
import { composeResultPlate, readOpenedGives } from "./resultPlate";
import { ResultPlateView } from "./ResultPlateView";

//  The night's result card and plate in each look they take, drawn at
//  their real size under the loading screen, so the first night's end
//  builds no GPU program in play: their classes, the seal's SVG gradients
//  and filters, the flare's inline drop shadows, the smoke's inline blur,
//  the next step's key chip, the plate's gift tiles, list and totals, and
//  each one's 48-unit shadow and noise over a box of its own size, and the
//  standings in both looks with the leader's crown.

const ignore = () => undefined;

/** A level 2 home night with a next step and its key, as the cards'
 *  facts. */
const facts: ResultFacts = {
    isOwn: true,
    pot: 40,
    isRising: false,
    isStaked: false,
    level: 2,
    groupLevel: 1,
    isSettled: true,
    restSeconds: 0,
    stake: {},
    back: {},
    lostTo: SiegeLoss.None,
    wave: 2,
    waves: 3,
    bites: {},
    isOwnNight: true,
};

/** One card per look: a raised rise with its flare, a night ended
 *  unfinished, and a lost one from level 4 with its smoke, its cause and
 *  its bell's rest. */
const looks: { stage: SiegeEndStage; facts: ResultFacts }[] = [
    {
        stage: SiegeStage.Held,
        facts: {
            ...facts,
            isRising: true,
            isStaked: true,
            groupLevel: 2,
            stake: { [Material.Wood]: 12 },
        },
    },
    { stage: SiegeStage.Retreat, facts },
    {
        stage: SiegeStage.Lost,
        facts: {
            ...facts,
            lostTo: SiegeLoss.Runner,
            level: 4,
            restSeconds: 600,
            back: { [Material.Wood]: 9 },
        },
    },
];

/** A Pine's board of eight, the player's own line pinned past the named
 *  lines in one column. */
const warmPineBoard: NonNullable<ResultFacts["pineBoard"]> = {
    results: {
        fight: BoardFight.Pine,
        end: PineEnd.Held,
        seconds: 372,
        counted: 12,
        columns: boardColumns.map((column) => ({
            column,
            lines: [1_900, 1_600, 900].map((value, index) => ({
                name: index === 1 ? "Warm" : "Ada",
                value: column === BoardColumn.Damage ? value : 3 - index,
            })),
        })),
    },
    own: [
        { column: BoardColumn.Damage, rank: 2, value: 1_600 },
        { column: BoardColumn.Embers, rank: 9, value: 1 },
        { column: BoardColumn.Revives, rank: 2, value: 2 },
    ],
    share: CacheShare.Half,
    stashed: [],
};

/** The card in each look, composed as a night's end composes it, and the
 *  Pine's held card with its board. */
export const warmCards = [
    ...looks.map(({ stage, facts: lookFacts }) =>
        composeResultCard({ kind: "home", stage }, lookFacts),
    ),
    composeResultCard(
        { kind: "pine", end: PineEnd.Held },
        {
            ...facts,
            pineAward: { embers: 20, roll: [] },
            pineBoard: warmPineBoard,
            pineMark: { wins: 3, lastWinAtSeconds: 1_764_600_000, leaders: [] },
        },
    ),
];

/** A night's list of three, the local player's row among them and a
 *  helper's, as the plate's warm copies read it. */
const warmResult: NightResultRecord = {
    rows: [
        {
            account: "a",
            name: "Ada",
            role: NightRole.Member,
            creatures: 31,
            damage: 1_600,
            flame: 3,
            revives: 0,
            leads: [BoardColumn.Embers],
        },
        {
            account: "warm",
            name: "",
            role: NightRole.Member,
            creatures: 26,
            damage: 1_730,
            flame: 2,
            revives: 2,
            leads: [BoardColumn.Damage, BoardColumn.Revives],
        },
        {
            account: "c",
            name: "Cy",
            role: NightRole.Helper,
            creatures: 21,
            damage: 1_560,
            flame: 1,
            revives: 1,
            leads: [],
        },
    ],
    wavesHeld: 4,
    waves: 4,
    kills: 78,
    lowestFlame: 0.41,
    seconds: 408,
    potEach: 57,
};

/** The plate in each look: a held rise to level 5 with the cards it
 *  opened, a lost night with its cause, its stake and no pay, and a held
 *  night fought alone, with the player's own numbers. */
const lookPlates = looks
    .filter(({ stage }) => stage !== SiegeStage.Retreat)
    .map(({ stage, facts: lookFacts }) => {
        const isHeld = stage === SiegeStage.Held;
        const plateFacts = isHeld
            ? { ...lookFacts, level: 5, groupLevel: 5, pot: 57 }
            : lookFacts;
        return {
            card: composeResultCard({ kind: "home", stage }, plateFacts),
            plate: composeResultPlate(
                isHeld
                    ? warmResult
                    : {
                          ...warmResult,
                          wavesHeld: 2,
                          potEach: 0,
                          lowestFlame: 0,
                      },
                {
                    account: "warm",
                    isHeld,
                    ownPot: plateFacts.pot,
                    gives: isHeld ? readOpenedGives(plateFacts, 5) : [],
                },
            ),
        };
    });

export const warmPlates = [
    ...lookPlates,
    {
        card: composeResultCard(
            { kind: "home", stage: SiegeStage.Held },
            { ...facts, pot: 40 },
        ),
        plate: composeResultPlate(
            { ...warmResult, rows: warmResult.rows.slice(1, 2) },
            { account: "warm", isHeld: true, ownPot: 40, gives: [] },
        ),
    },
];

/** The scale that fits a box of `width` by `height` CSS px on a screen of
 *  `screenWidth` by `screenHeight`, and its own size where it fits. */
export function readFitScale(
    width: number,
    height: number,
    screenWidth: number,
    screenHeight: number,
): number {
    if (width === 0 || height === 0) return 1;
    return Math.min(1, screenWidth / width, screenHeight / height);
}

/** Scales `element` down to the screen where it is larger, from its top
 *  left corner, so each part of the card draws inside it. */
function fitToScreen(element: HTMLElement | null) {
    if (!element) return;
    const scale = readFitScale(
        element.offsetWidth,
        element.offsetHeight,
        window.innerWidth,
        window.innerHeight,
    );
    if (scale >= 1) return;
    element.style.transformOrigin = "top left";
    element.style.transform = `scale(${scale})`;
}

/** Each look of the night's result card and plate, each in a WarmHud of
 *  its own at the screen's corner, and scaled down to a screen smaller than it, such
 *  as a phone's held either way, so every part of it draws. The WarmHuds
 *  join a frame apart, so each card draws alone on top in its frame,
 *  since the compositor skips what a later card's opaque layer covers. */
export function ResultCardWarmHud() {
    return [
        ...warmCards.map((card, index) => (
            <WarmHud key={`card-${index}`}>
                <Text as="div" className="fixed top-0 left-0">
                    {/* eslint-disable-next-line restricted/syntax -- a box the warm-up scales through its ref, which Text cannot take */}
                    <div ref={fitToScreen}>
                        <ResultCardView card={card} onContinue={ignore} />
                    </div>
                </Text>
            </WarmHud>
        )),
        ...warmPlates.map(({ card, plate }, index) => (
            <WarmHud key={`plate-${index}`}>
                <Text as="div" className="fixed top-0 left-0">
                    {/* eslint-disable-next-line restricted/syntax -- as above */}
                    <div ref={fitToScreen}>
                        <ResultPlateView
                            card={card}
                            plate={plate}
                            onContinue={ignore}
                        />
                    </div>
                </Text>
            </WarmHud>
        )),
    ];
}
