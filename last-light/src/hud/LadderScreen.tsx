import {
    Align,
    Button,
    ButtonVariant,
    formatHudLength,
    Gap,
    Heading,
    Icon,
    isMotionReduced,
    Justify,
    Modal,
    ModalVariant,
    engineActions,
    readBoundKeys,
    Row,
    Stack,
    takeCancel,
    takeInput,
    Text,
    useAction,
    useSettings,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import {
    DownedTrait,
    readLocalCharacter,
    type World,
} from "@spawnite/engine/core";
import {
    useEffect,
    useEffectEvent,
    useLayoutEffect,
    useRef,
    type CSSProperties,
    type ReactNode,
} from "react";
import { create } from "zustand";
import { materialNames } from "../gathering/resources";
import { useGroupPanel } from "../group/GroupPanel";
import { ItemPicture } from "../items/ItemPicture";
import {
    LadderState,
    readLadderRows,
    type LadderGive,
} from "../lantern/ladderRows";
import { LanternTrait } from "../lantern/lantern";
import { useLanternPanel } from "../lantern/LanternPanel";
import { isOtherHome } from "../night/homeNight";
import { lanterns } from "../lantern/lanterns.plugin";
import { setLanternOut } from "../lantern/PlantTool";
import { readHealInUse, usingLine } from "../deep/heals";
import { HitFlash, openMap, useMapScreen } from "../map/MapScreen";
import { KeyChip, MainAction, QuietKey } from "./Card";
import {
    readGiftPicture,
    sparkPicture,
    type GiftPicture,
} from "./ladderPictures";
import {
    CostKind,
    listTrackRegions,
    pickTrackGifts,
    readLadderFacts,
    readLadderPanel,
    readOpenLevel,
    stepLevel,
    type LadderCost,
    type LadderFacts,
    type LadderPanel,
} from "./ladderView";
import { Seal, SealState } from "./Seal";

//  The lantern's levels on one screen, as wiki/ui/frames/lantern-levels-*
//  show it: the track of 12, and under it the open level's costs and what
//  it gives. U opens and closes it anywhere, and A and D, the arrows or a
//  click open another level. It covers the play and holds the player's
//  input, as the bag does, since A and D would walk the character. It
//  reads the player's own group alone.

/** Whether the screen is open, and the level a player chose, or null for
 *  the one it opens on. */
interface LadderScreenState {
    isOpen: boolean;
    level: number | null;
    /** Why the last action did nothing, or null. */
    refusal: string | null;
}

/** The store of whether the screen is open, and on which level. */
export const useLadderScreen = create<LadderScreenState>(() => ({
    isOpen: false,
    level: null,
    refusal: null,
}));

/** Opens the screen on the home's next level, as U does. */
export function openLadder() {
    useLadderScreen.setState({ isOpen: true, level: null, refusal: null });
}

const closeLadder = () =>
    useLadderScreen.setState({ isOpen: false, level: null, refusal: null });

const choose = (level: number) =>
    useLadderScreen.setState({ level, refusal: null });

/** Whether the local player's character is using a heal. */
function readIsHealing(world: World) {
    const character = readLocalCharacter(world);
    return !!character && readHealInUse(character) !== null;
}

/** Whether the local player's character is knocked out. */
const readIsDowned = (world: World) =>
    readLocalCharacter(world)?.has(DownedTrait) ?? false;

/** Seals' heights on the track, the open level's the larger. */
const sealSizes = { rung: 70, open: 88 } as const;

/** Each state's seal. */
const seals: Readonly<Record<LadderState, SealState>> = {
    [LadderState.Reached]: SealState.Lit,
    [LadderState.Next]: SealState.Rising,
    [LadderState.Later]: SealState.Next,
};

/** Space between two blocks of the screen, in HUD units, inline since a
 *  `Stack`'s own gap races a class. */
const spaced = (units: number): CSSProperties => ({
    gap: formatHudLength(units),
});

/** The words under a level's seal, or a check for one behind the home. */
function readRungMark(
    level: number,
    state: LadderState,
    homeLevel: number,
): ReactNode {
    if (level === homeLevel) return "You are here";
    if (state === LadderState.Next) return "Next";
    if (state === LadderState.Reached)
        return (
            <Icon
                name="check"
                className="size-[calc(var(--hud-unit)*18)] text-current"
            />
        );
    return null;
}

/** A level's place on the track in words, as its button says aloud. */
function nameRung(
    level: number,
    state: LadderState,
    { homeLevel, isOpen }: { homeLevel: number; isOpen: boolean },
) {
    const place = level === homeLevel ? "you are here" : state;
    return `Level ${level}, ${place}${isOpen ? ", open" : ""}`;
}

/** One level on the track. */
function Rung({
    level,
    state,
    gives,
    homeLevel,
    isOpen,
}: {
    level: number;
    state: LadderState;
    gives: readonly LadderGive[];
    homeLevel: number;
    isOpen: boolean;
}) {
    return (
        <Stack
            gap={Gap.None}
            align={Align.Stretch}
            className={`ll-rung ll-${state}${isOpen ? " ll-open" : ""}${level === homeLevel ? " ll-home" : ""}`}
        >
            <Button
                variant={ButtonVariant.Plain}
                label={nameRung(level, state, { homeLevel, isOpen })}
                className="ll-rung-tab"
                classNames={{ icon: "ll-rung-face" }}
                onPress={() => choose(level)}
            >
                <Text className="ll-rung-seal">
                    <Seal
                        level={level}
                        state={seals[state]}
                        size={isOpen ? sealSizes.open : sealSizes.rung}
                    />
                </Text>
                <Text className="ll-label ll-rung-mark">
                    {readRungMark(level, state, homeLevel)}
                </Text>
                <Text className="ll-rung-gifts">
                    {pickTrackGifts(gives).map(({ key }) => (
                        <ItemPicture
                            key={key}
                            {...readGiftPicture(key)}
                            glyphClassName="ll-rung-glyph"
                            pictureClassName="ll-rung-picture"
                        />
                    ))}
                </Text>
            </Button>
        </Stack>
    );
}

/** The 12 levels on one line, under the ground each stretch opens. */
function Track({
    homeLevel,
    openLevel,
}: {
    homeLevel: number;
    openLevel: number;
}) {
    return (
        <Stack gap={Gap.None} align={Align.Stretch}>
            <Row gap={Gap.None} className="ll-rungs">
                {listTrackRegions().map(({ name, from, to }) => (
                    <Text
                        key={name}
                        className="ll-label ll-region"
                        style={{ gridColumn: `${from} / ${to + 1}` }}
                    >
                        {name}
                    </Text>
                ))}
            </Row>
            <Row
                gap={Gap.None}
                className="ll-rungs"
                role="group"
                aria-label="The lantern's 12 levels"
            >
                {readLadderRows(homeLevel).map(({ level, state, gives }) => (
                    <Rung
                        key={level}
                        level={level}
                        state={state}
                        gives={gives}
                        homeLevel={homeLevel}
                        isOpen={level === openLevel}
                    />
                ))}
            </Row>
        </Stack>
    );
}

/** A row's cell: the painted thing in a dark well. */
function Cell({ item, flat }: GiftPicture) {
    return (
        <Text className="ll-cell">
            <ItemPicture
                item={item}
                flat={flat}
                glyphClassName="ll-cell-glyph"
                pictureClassName="ll-cell-picture"
            />
        </Text>
    );
}

/** A cost's picture. */
const readCostPicture = (key: LadderCost["key"]): GiftPicture =>
    key === CostKind.Spark
        ? sparkPicture
        : { item: key, flat: materialNames[key].icon };

/** The check a paid or a full cost leads its count with. */
const Check = () => (
    <Icon name="check" className="ll-check size-[calc(var(--hud-unit)*28)]" />
);

/** What a cost's row says aloud. */
function nameCost(
    { name, needed, putIn, short }: LadderCost,
    counted: LadderPanel["counted"],
) {
    if (putIn === null) return `${name}, ${needed}`;
    return `${name}, ${putIn} ${counted} of ${needed}${short > 0 ? `, ${short} short` : ""}`;
}

/** One cost: what it is, where it comes from, and how much is put in. */
function CostRow({
    cost,
    counted,
}: {
    cost: LadderCost;
    counted: LadderPanel["counted"];
}) {
    const { name, source, needed, putIn, short, isPaid } = cost;
    return (
        <Row
            gap={Gap.None}
            role="listitem"
            aria-label={nameCost(cost, counted)}
            className={`ll-cost${short === 0 && putIn !== null ? " ll-full" : ""}`}
        >
            <Cell {...readCostPicture(cost.key)} />
            <Stack gap={Gap.None} align={Align.Start} className="ll-cost-words">
                <Text className="ll-display ll-cost-name">{name}</Text>
                <Text className="ll-body ll-cost-source">{source}</Text>
            </Stack>
            <Stack gap={Gap.None} align={Align.End} className="ll-cost-count">
                <Text className="ll-number ll-cost-number">
                    {(isPaid || (putIn !== null && short === 0)) && <Check />}
                    {putIn === null ? (
                        needed
                    ) : (
                        <>
                            {putIn}
                            <Text className="ll-cost-needed">/ {needed}</Text>
                        </>
                    )}
                </Text>
                {short > 0 && (
                    <Text className="ll-number ll-cost-short">
                        {short} short
                    </Text>
                )}
            </Stack>
            {putIn !== null && (
                <Text className="ll-cost-bar">
                    <Text
                        className="ll-cost-fill"
                        style={{ width: `${(putIn / needed) * 100}%` }}
                    >
                        {null}
                    </Text>
                </Text>
            )}
        </Row>
    );
}

/** The last thing a level takes: the act, after its costs. */
function ActRow({
    icon,
    name,
    line,
    isDone,
    input,
}: {
    icon: "moon" | "flag";
    name: string;
    line: string;
    isDone: boolean;
    input?: typeof lanterns.actions.plant;
}) {
    return (
        <Row gap={Gap.None} role="listitem" className="ll-cost ll-act">
            <Text className="ll-act-icon">
                <Icon
                    name={icon}
                    className="size-[calc(var(--hud-unit)*34)] text-current"
                />
            </Text>
            <Stack gap={Gap.None} align={Align.Start} className="ll-cost-words">
                <Text className="ll-display ll-cost-name">{name}</Text>
                <Text className="ll-body ll-cost-source">
                    {line}
                    {input && !isDone && <KeyChip input={input} />}
                </Text>
            </Stack>
            {isDone && <Check />}
        </Row>
    );
}

/** The left half: what the open level asks. */
function Asks({ panel }: { panel: LadderPanel }) {
    const isReached = panel.state === LadderState.Reached;
    return (
        <Stack gap={Gap.None} align={Align.Stretch} className="ll-asks">
            <Row gap={Gap.None} justify={Justify.Between} align={Align.End}>
                <Heading level={2} className="ll-display ll-ladder-title">
                    {isReached
                        ? `Level ${panel.level} reached`
                        : `To reach level ${panel.level}`}
                </Heading>
                {panel.tally && (
                    <Text className="ll-label ll-tally">{panel.tally}</Text>
                )}
            </Row>
            <Stack
                gap={Gap.None}
                align={Align.Stretch}
                role="list"
                className="ll-costs"
            >
                {panel.costs.map((cost) => (
                    <CostRow
                        key={cost.key}
                        cost={cost}
                        counted={panel.counted}
                    />
                ))}
                {panel.night && (
                    <ActRow
                        icon="moon"
                        name={
                            panel.night.isDone
                                ? "Night held"
                                : panel.costs.length > 0
                                  ? "Then hold the night"
                                  : "Hold the night"
                        }
                        line={`${panel.night.waves} waves, started at your lantern`}
                        isDone={panel.night.isDone}
                    />
                )}
                {panel.isPlanting && (
                    <ActRow
                        icon="flag"
                        name={isReached ? "Lantern planted" : "Plant a lantern"}
                        line="A home starts with planting a lantern"
                        isDone={isReached}
                        input={lanterns.actions.plant}
                    />
                )}
            </Stack>
        </Stack>
    );
}

/** The cards a row holds, so any level's gifts stand in one or two rows. */
export function countGiftColumns(gifts: number) {
    if (gifts <= 3) return 3;
    return Math.ceil(gifts / 2);
}

/** One gift. */
function GiftCard({ gift }: { gift: LadderGive }) {
    return (
        <Stack
            gap={Gap.None}
            align={Align.Center}
            justify={Justify.Center}
            role="listitem"
            className="ll-gift"
        >
            <Text className="ll-cell ll-gift-cell">
                <ItemPicture
                    {...readGiftPicture(gift.key)}
                    glyphClassName="ll-cell-glyph"
                    pictureClassName="ll-cell-picture"
                />
                {gift.figure && (
                    <Text className="ll-number ll-gift-figure">
                        {gift.figure}
                    </Text>
                )}
            </Text>
            <Stack
                gap={Gap.None}
                align={Align.Center}
                className="ll-gift-words"
            >
                <Text className="ll-display ll-gift-name">{gift.name}</Text>
                {gift.detail && (
                    <Text className="ll-body ll-gift-detail">
                        {gift.detail}
                    </Text>
                )}
            </Stack>
        </Stack>
    );
}

/** The right half: what the open level gives. */
function Gives({ panel }: { panel: LadderPanel }) {
    const columns = countGiftColumns(panel.gives.length);
    //  Two cards keep a third's width each and stand in the middle; a lone
    //  card takes two thirds, so it never reads as two cards missing.
    const shown = Math.max(Math.min(panel.gives.length, columns), 1);
    const third = `(100% - var(--hud-unit) * ${14 * (columns - 1)}) / ${columns}`;
    const width =
        shown === 1 && columns > 1
            ? `calc(${third} * 2 + var(--hud-unit) * 14)`
            : shown < columns
              ? `calc(${third})`
              : "minmax(0, 1fr)";
    return (
        <Stack gap={Gap.None} align={Align.Stretch} className="ll-gives">
            <Heading
                level={2}
                className="ll-display ll-ladder-title ll-ladder-gives"
            >
                Level {panel.level} gives
            </Heading>
            <Row
                gap={Gap.None}
                role="list"
                className={`ll-gifts${panel.gives.length > 3 ? " ll-many" : ""}${panel.gives.length === 1 ? " ll-lone" : ""}`}
                style={{
                    gridTemplateColumns: `repeat(${shown}, ${width})`,
                    justifyContent: "center",
                }}
            >
                {panel.gives.map((gift) => (
                    <GiftCard key={gift.key} gift={gift} />
                ))}
            </Row>
        </Stack>
    );
}

/** The foot's one action: back to the level the screen opens on, else the
 *  act that moves the home toward it from where the player stands. */
function FootAction({
    openLevel,
    homeLevel,
    isAtHome,
}: {
    openLevel: number;
    homeLevel: number;
    isAtHome: boolean;
}) {
    const world = useWorld();
    const own = readOpenLevel(homeLevel);
    if (openLevel !== own)
        return (
            <Button
                variant={ButtonVariant.Plain}
                className="ll-action ll-cold"
                classNames={{ icon: "ll-action-face" }}
                onPress={() => choose(own)}
            >
                <Text className="ll-key">Space</Text>
                Back to level {own}
            </Button>
        );
    if (homeLevel === 0)
        return (
            <MainAction
                input={lanterns.actions.plant}
                label="Take out the lantern"
                onPress={() => takeOutLantern(world)}
            />
        );
    if (isAtHome)
        return (
            <MainAction
                input={engineActions.interact}
                label="Put in at the lantern"
                onPress={openLantern}
            />
        );
    return (
        <MainAction
            input={lanterns.actions.map}
            label="Open the map"
            onPress={showMap}
        />
    );
}

//  Each shuts the screen first: while it holds the input nothing else acts.
function takeOutLantern(world: World) {
    if (setLanternOut(readLocalCharacter(world), true)) closeLadder();
    else useLadderScreen.setState({ refusal: usingLine });
}

function openLantern() {
    closeLadder();
    useLanternPanel.setState((state) => ({ lantern: state.inReach }));
}

function showMap() {
    closeLadder();
    openMap();
}

/** The whole screen, mounted while it is open. */
function LadderContent({ facts }: { facts: LadderFacts }) {
    const world = useWorld();
    const { homeLevel } = facts;
    const chosen = useLadderScreen((state) => state.level);
    const refusal = useLadderScreen((state) => state.refusal);
    //  The heal's refusal lasts while the heal does, and while the action
    //  it answers stands.
    const isHealing = useWorldRead(readIsHealing);
    useEffect(() => {
        if (!isHealing || homeLevel !== 0)
            useLadderScreen.setState({ refusal: null });
    }, [isHealing, homeLevel]);
    const openLevel = chosen ?? readOpenLevel(homeLevel);
    //  Its own home's lantern: a helper at another home's puts in from
    //  that home's window, not from this ladder.
    const inReach = useLanternPanel((state) => state.inReach);
    const isAtHome = useWorldRead(
        (world) => !!inReach?.get(LanternTrait) && !isOtherHome(world, inReach),
    );
    const panel = readLadderPanel(facts, openLevel);
    const rootRef = useRef<HTMLDivElement>(null);
    const halvesRef = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        //  The dialog opens on the screen itself, which no key presses, so
        //  Space stays the way back until the player tabs. Stack takes
        //  neither, and React writes no autofocus.
        const root = rootRef.current;
        if (!root) return;
        root.tabIndex = -1;
        root.setAttribute("autofocus", "");
    }, []);
    useEffect(() => {
        //  As every card comes in: a fade and a small rise, the fade alone
        //  for a player who asked for less motion. jsdom has no animations.
        const rise = isMotionReduced(useSettings.getState())
            ? "none"
            : `translateY(${formatHudLength(8)})`;
        rootRef.current?.animate?.(
            [
                { opacity: 0, transform: rise },
                { opacity: 1, transform: "none" },
            ],
            { duration: 150, easing: "ease-out" },
        );
    }, []);
    useEffect(() => {
        //  A focused level gives way to the open one.
        const open = rootRef.current?.querySelector(".ll-rung.ll-open button");
        if (
            document.activeElement?.closest(".ll-rung") &&
            open instanceof HTMLElement
        )
            open.focus();
        halvesRef.current?.animate?.([{ opacity: 0.25 }, { opacity: 1 }], {
            duration: 140,
            easing: "ease-out",
        });
    }, [openLevel]);
    const onKey = useEffectEvent((event: KeyboardEvent) => {
        //  A key held with Ctrl, Alt or Meta is the browser's shortcut.
        if (event.ctrlKey || event.altKey || event.metaKey) return false;
        //  A key in another dialog over the screen, such as the engine's
        //  menu, is that dialog's.
        if (
            event.target instanceof Element &&
            event.target.closest("dialog") !== null &&
            event.target.closest(".ll-ladder-dialog") === null
        )
            return false;
        //  Space on a focused button is its own press, but on the open
        //  level's, which has nothing to open.
        if (
            event.code === "Space" &&
            event.target instanceof HTMLButtonElement &&
            event.target.closest(".ll-rung.ll-open") === null
        )
            return false;
        const act = readKeyAct(event.code, {
            world,
            openLevel,
            homeLevel,
            isAtHome,
        });
        if (!act) return false;
        if (!event.repeat || isStep(event.code)) act();
        return true;
    });
    useEffect(() => takeInput({ onKey: (event) => onKey(event) }), []);
    const isMapTheAction =
        homeLevel > 0 && !isAtHome && openLevel === readOpenLevel(homeLevel);
    return (
        <>
            <Stack
                ref={rootRef}
                gap={Gap.None}
                align={Align.Stretch}
                className="ll-ladder"
            >
                <Row gap={Gap.None} justify={Justify.Between}>
                    <Heading level={1} className="ll-display ll-ladder-head">
                        Lantern levels
                    </Heading>
                    <QuietKey
                        input={lanterns.actions.ladder}
                        label="Close"
                        onPress={closeLadder}
                    />
                </Row>
                <Track homeLevel={homeLevel} openLevel={openLevel} />
                <Stack
                    gap={Gap.None}
                    align={Align.Stretch}
                    className={`ll-card ll-ladder-panel${panel.state === LadderState.Later ? " ll-ladder-locked" : ""}`}
                >
                    <Row
                        ref={halvesRef}
                        gap={Gap.None}
                        align={Align.Stretch}
                        className="ll-ladder-halves"
                    >
                        <Asks panel={panel} />
                        <Gives panel={panel} />
                    </Row>
                    <Row
                        gap={Gap.None}
                        justify={Justify.Between}
                        className="ll-ladder-foot"
                    >
                        <Row gap={Gap.None} style={spaced(40)}>
                            <Text className="ll-quiet">
                                <Text className="ll-key">A</Text>
                                <Text className="ll-key">D</Text>
                                Another level, or click one
                            </Text>
                            {!isMapTheAction && (
                                <QuietKey
                                    input={lanterns.actions.map}
                                    label="Open the map"
                                    onPress={showMap}
                                />
                            )}
                        </Row>
                        <Stack gap={Gap.None} className="ll-ladder-action">
                            {refusal && (
                                <Stack
                                    role="status"
                                    gap={Gap.None}
                                    align={Align.End}
                                >
                                    <Text className="ll-label ll-ladder-refusal">
                                        {refusal}
                                    </Text>
                                </Stack>
                            )}
                            <FootAction
                                openLevel={openLevel}
                                homeLevel={homeLevel}
                                isAtHome={isAtHome}
                            />
                        </Stack>
                    </Row>
                </Stack>
            </Stack>
            <HitFlash />
        </>
    );
}

const stepKeys: Readonly<Record<string, number>> = {
    KeyA: -1,
    ArrowLeft: -1,
    KeyD: 1,
    ArrowRight: 1,
};

/** Whether `code` steps along the track, which a held key repeats. */
const isStep = (code: string) => Object.hasOwn(stepKeys, code);

/** What the key `code` does on the screen, or null for a key that is not
 *  its own. */
function readKeyAct(
    code: string,
    {
        world,
        openLevel,
        homeLevel,
        isAtHome,
    }: {
        world: World;
        openLevel: number;
        homeLevel: number;
        isAtHome: boolean;
    },
): (() => void) | null {
    const isKey = (action: Parameters<typeof readBoundKeys>[0]) =>
        readBoundKeys(action).some((key) => key === code);
    if (isStep(code)) return () => choose(stepLevel(openLevel, stepKeys[code]));
    if (isKey(lanterns.actions.ladder)) return closeLadder;
    if (isKey(lanterns.actions.map)) return showMap;
    const own = readOpenLevel(homeLevel);
    //  The rest are the foot's own action, which the open level decides.
    if (openLevel !== own) return code === "Space" ? () => choose(own) : null;
    if (isKey(lanterns.actions.plant) && homeLevel === 0)
        return () => takeOutLantern(world);
    if (isKey(engineActions.interact) && isAtHome) return openLantern;
    return null;
}

/** The screen's facts, read only while it is open. */
function OpenLadder() {
    const facts = useWorldRead(readLadderFacts);
    //  A knocked-out player sees their own screen.
    const isDowned = useWorldRead(readIsDowned);
    useEffect(() => {
        if (isDowned) closeLadder();
    }, [isDowned]);
    return facts && <LadderContent facts={facts} />;
}

/** The lantern's levels: U opens and closes the screen, and the Escape
 *  menu's row opens it. */
export function LadderScreen() {
    const world = useWorld();
    const isOpen = useLadderScreen((state) => state.isOpen);
    //  The engine's `cancel` closes the screen; Escape opens the menu over it.
    useEffect(() => (isOpen ? takeCancel(closeLadder) : undefined), [isOpen]);
    //  It covers the play, so it shuts what else does, and gives way to
    //  one of them that opens.
    useEffect(() => {
        if (!isOpen) return;
        useMapScreen.setState({ isOpen: false });
        useGroupPanel.setState({ isOpen: false });
        useLanternPanel.setState({ lantern: null });
        const stops = [
            useMapScreen.subscribe((state) => state.isOpen && closeLadder()),
            useGroupPanel.subscribe((state) => state.isOpen && closeLadder()),
        ];
        return () => stops.forEach((stop) => stop());
    }, [isOpen]);
    //  A new world, as a hot update makes, starts with it shut.
    useEffect(() => closeLadder, [world]);
    useAction(lanterns.actions.ladder, { onPress: openLadder });
    return (
        <Modal
            open={isOpen}
            title="Lantern levels"
            variant={ModalVariant.Bare}
            onClose={closeLadder}
            dialogClassName="ll-ladder-dialog !inset-0 !m-0 !h-dvh !max-h-none !w-screen !max-w-none !p-0 backdrop:bg-black/60"
            className="relative size-full"
        >
            {isOpen && <OpenLadder />}
        </Modal>
    );
}
