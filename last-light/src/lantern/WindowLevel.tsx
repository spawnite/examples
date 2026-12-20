import { PressArea } from "./PressArea";
import {
    Align,
    Button,
    ButtonVariant,
    DropTarget,
    Gap,
    Heading,
    Icon,
    Justify,
    Row,
    Stack,
    Text,
} from "@spawnite/engine";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { KeyChip, QuietKey } from "../hud/Card";
import { GiftTile } from "../hud/GiftTile";
import { Seal, SealState } from "../hud/Seal";
import { lanterns } from "./lanterns.plugin";
import { EmberSource } from "../gathering/materials";
import { Material, materialNames } from "../gathering/resources";
import {
    isReplayPicked,
    type LanternWindowState,
    type WindowNeed,
    type WindowSpot,
} from "./windowState";
import { isMaterialDrag, type BagOrders, type MaterialDrag } from "./WindowBag";
import { Check, EmberPicture, ThingPicture } from "./WindowThings";
import { placeSpots } from "./spotSlots";

//  The middle plate of the lantern's window: the level and the next, what
//  the next needs and holds, every player's spot, what the level gives, and
//  the fuel.

/** Where a material dragged out of the bag lands. */
function PutTarget({
    orders,
    className,
    children,
}: {
    orders: BagOrders;
    className?: string;
    children: ReactNode;
}) {
    return (
        <DropTarget<MaterialDrag>
            accepts={isMaterialDrag}
            onDrop={({ material, from }) => orders.onAsk(material, from)}
            className={className}
        >
            {children}
        </DropTarget>
    );
}

/** The level's seals and its name. */
function LevelHead({
    state,
    onLevels,
}: {
    state: LanternWindowState;
    onLevels: () => void;
}) {
    const { level } = state;
    //  A replay fights tonight's level alone: the rise's seal and arrow
    //  leave the head, and a note says what the night takes.
    const isReplay = isReplayPicked(state);
    const nextLevel = isReplay ? null : state.nextLevel;
    const levels = (
        <QuietKey
            input={lanterns.actions.ladder}
            label="Levels"
            onPress={onLevels}
        />
    );
    const isFirst = level === 1;
    const seals = (
        <Row gap={Gap.None} className="ll-lw-seals">
            <Seal level={level} size={isFirst ? 150 : 62} />
            {nextLevel !== null && (
                <>
                    <Icon
                        name="arrow-big-right"
                        className="ll-lw-arrow text-current"
                    />
                    <Text className="ll-lw-next">
                        <Seal
                            level={nextLevel}
                            size={isFirst ? 194 : 80}
                            state={SealState.Next}
                        />
                    </Text>
                </>
            )}
        </Row>
    );
    const title =
        nextLevel === null
            ? `Level ${level}`
            : `Level ${level} to ${nextLevel}`;
    if (isFirst)
        return (
            <Stack gap={Gap.None} className="ll-lw-first">
                {seals}
                <Heading level={2} className="ll-display ll-lw-level">
                    {title}
                </Heading>
                <Text className="ll-body ll-lw-first-line">
                    Nothing to put in. Hold one night.
                </Text>
                {levels}
            </Stack>
        );
    return (
        <Row gap={Gap.None} className="ll-lw-head">
            {seals}
            <Stack gap={Gap.None} align={Align.Start} className="ll-lw-words">
                <Heading level={2} className="ll-display ll-lw-level">
                    {title}
                </Heading>
                {isReplay && (
                    <Row
                        gap={Gap.None}
                        role="note"
                        aria-label="Replay"
                        className="ll-lw-replay"
                    >
                        <Text className="ll-body">{readReplayNote(state)}</Text>
                    </Row>
                )}
                {levels}
            </Stack>
        </Row>
    );
}

/** The needs in their groups, each under its label: one group, or on a
 *  replay tonight's boost apart from the rise's needs, which wait for a
 *  later night. */
function listNeedGroups(state: LanternWindowState) {
    const { needs, nextLevel, spots } = state;
    if (needs.length === 0) return [];
    const shared = spots.length > 1 ? ", shared" : "";
    if (nextLevel === null)
        return [{ label: "Tonight needs", needs, isDense: false }];
    const riseLabel = `Level ${nextLevel} needs${shared}`;
    if (!isReplayPicked(state))
        return [
            {
                label: riseLabel,
                needs,
                isDense: countCostCards(state) > 3,
            },
        ];
    const tonight = needs.filter(({ key }) => key === "boost");
    const rise = needs.filter(({ key }) => key !== "boost");
    return [
        ...(tonight.length > 0
            ? [{ label: "Tonight needs", needs: tonight, isDense: false }]
            : []),
        ...(rise.length > 0
            ? [
                  {
                      label: `${riseLabel}, for the rise`,
                      needs: rise,
                      isDense: rise.length > 3,
                  },
              ]
            : []),
    ];
}

/** What a replay takes, in words: nothing, or only its boost, which the
 *  start pays from what is put in before the rest waits for the rise. */
function readReplayNote({ needs, nextLevel }: LanternWindowState): string {
    const boost = needs.find(({ key }) => key === "boost");
    return boost
        ? `A replay pays its boost's ${boost.need} embers from what is put in. The rest stays in the lantern for the rise to level ${nextLevel}.`
        : `A replay needs nothing put in. What is in the lantern stays there for the rise to level ${nextLevel}.`;
}

/** The reader's embers in words, carried and banked apart and never one
 *  sum, such as "30 and 207 banked". */
const readEmberWords = ({
    carried,
    banked,
}: {
    carried: number;
    banked: number;
}) =>
    [
        ...(carried > 0 || banked === 0 ? [String(carried)] : []),
        ...(banked > 0 ? [`${banked} banked`] : []),
    ].join(" and ");

/** What a need still short says under its bar: what the reader has to put
 *  in where that covers it, and else where it comes from. */
function NeedNote({
    need: { key, source },
    isCovered,
    spendable,
    embers,
}: {
    need: WindowNeed;
    /** Whether the reader has all that is short of it. */
    isCovered: boolean;
    spendable: number;
    embers: { carried: number; banked: number };
}) {
    if (isCovered)
        return (
            <Text className="ll-lw-carried">
                {key === "ember"
                    ? `You have ${readEmberWords(embers)}`
                    : key === "boost"
                      ? "You have enough"
                      : `You have ${spendable}`}
            </Text>
        );
    return (
        <>
            <Text className="ll-lw-source-words">{source}</Text>
            {key !== "ember" && key !== "boost" && (
                <KeyChip input={lanterns.actions.map} />
            )}
        </>
    );
}

/** One thing the next level needs, against what is in. Its check and bar
 *  say it is full, and its edge is red only while the reader cannot cover
 *  it. */
function NeedCard({
    need,
    spendable,
    embers,
}: {
    need: WindowNeed;
    /** What the reader can put toward `need`: an ember's carried and
     *  banked together, as a bound, never a count shown. */
    spendable: number;
    /** The reader's embers, carried and banked, each its own. */
    embers: { carried: number; banked: number };
}) {
    const { key, name, count, short } = need;
    const isFull = short === 0;
    const isCovered = spendable >= short;
    const readWidth = (amount: number) =>
        `${Math.min(amount / need.need, 1) * 100}%`;
    return (
        <Stack
            gap={Gap.None}
            align={Align.Stretch}
            role="listitem"
            aria-label={`${name}, ${count} of ${need.need}${isFull ? "" : `, ${short} short`}`}
            className={`ll-lw-need${isFull ? "" : isCovered ? " ll-covered" : " ll-short"}`}
        >
            <Row gap={Gap.None} className="ll-lw-need-top">
                {/*  A boost is paid in embers, so it wears their picture. */}
                <ThingPicture
                    item={key === "boost" ? Material.Ember : key}
                    className="ll-lw-need-picture"
                />
                <Stack gap={Gap.None} align={Align.Start}>
                    <Text className="ll-label ll-lw-need-name">{name}</Text>
                    <Text className="ll-number ll-lw-need-count">
                        {/*  As wide as the whole, so the total beside it
                             stands still as the count grows. */}
                        <Text
                            className="ll-lw-have"
                            style={{
                                minWidth: `${String(need.need).length}ch`,
                            }}
                        >
                            {count}
                        </Text>
                        <Text className="ll-lw-of"> / {need.need}</Text>
                    </Text>
                </Stack>
                {isFull && <Check />}
            </Row>
            <Text className="ll-lw-bar">
                {/*  What the reader could put in, paler under what is in. */}
                <Text
                    className="ll-lw-fill ll-ready"
                    style={{ width: readWidth(count + spendable) }}
                >
                    {null}
                </Text>
                <Text
                    className="ll-lw-fill"
                    style={{ width: readWidth(count) }}
                >
                    {null}
                </Text>
            </Text>
            <Row gap={Gap.None} className="ll-body ll-lw-source">
                {!isFull && (
                    <NeedNote
                        need={need}
                        isCovered={isCovered}
                        spendable={spendable}
                        embers={embers}
                    />
                )}
            </Row>
        </Stack>
    );
}

/** The most cost cards `state`'s night can show: its needs, and the
 *  boost's once one is picked, so picking one never reflows the row. */
const countCostCards = ({ needs, boost }: LanternWindowState) =>
    needs.filter(({ key }) => key !== "boost").length + (boost.isOpen ? 1 : 0);

/** What the reader can put toward `need`: a material's bag count, and
 *  embers carried and banked together. On a rise, a boost's embers are
 *  what the stake still short leaves, since the start takes the stake
 *  first. A replay stakes nothing. */
function readSpendable(
    need: WindowNeed,
    { needs, isHelper, pick }: LanternWindowState,
    held: Readonly<Partial<Record<string, number>>>,
): number {
    //  A helper puts in embers alone.
    if (isHelper && need.key !== Material.Ember && need.key !== "boost")
        return 0;
    if (need.key !== "boost") return held[need.key] ?? 0;
    const stake = pick.isRise
        ? (needs.find((each) => each.key === Material.Ember)?.short ?? 0)
        : 0;
    return Math.max((held[Material.Ember] ?? 0) - stake, 0);
}

/** One material of one spot: what its player put in, and in the reader's
 *  own spot, a press that takes it back or puts in what is due. */
function SpotCell({
    material,
    count,
    isYours,
    canPut,
    orders,
}: {
    material: Material;
    count: number;
    isYours: boolean;
    /** Whether the reader's press would put some in. */
    canPut: boolean;
    orders: BagOrders;
}) {
    const { displayName } = materialNames[material];
    const face =
        count > 0 ? (
            <>
                <ThingPicture item={material} className="ll-lw-spot-picture" />
                <Text className={`ll-number${count >= 1000 ? " ll-long" : ""}`}>
                    {count}
                </Text>
            </>
        ) : (
            <Icon name="plus" className="ll-lw-plus text-current" />
        );
    if (!isYours || (count === 0 && !canPut))
        return (
            <Text
                className={`ll-lw-put${count > 0 ? "" : " ll-empty"}`}
                aria-label={`${count} ${displayName.toLowerCase()}`}
            >
                {count > 0 && face}
            </Text>
        );
    return (
        <PressArea onContextMenu={() => orders.onTakeAll(material)}>
            <Button
                variant={ButtonVariant.Plain}
                className={`ll-lw-put ll-yours${count > 0 ? "" : " ll-empty"}`}
                classNames={{ icon: "ll-lw-put-face" }}
                label={
                    count > 0
                        ? `Take back ${count} ${displayName.toLowerCase()}`
                        : `Put in ${displayName.toLowerCase()}`
                }
                onPress={() =>
                    count > 0
                        ? orders.onTakeAll(material)
                        : orders.onAsk(material, EmberSource.Any)
                }
            >
                {face}
            </Button>
        </PressArea>
    );
}

/** One player's spot. */
function SpotCard({
    spot,
    state,
    held,
    orders,
}: {
    spot: WindowSpot;
    state: LanternWindowState;
    held: Readonly<Record<string, number>>;
    orders: BagOrders;
}) {
    const { name, isYou, isIn, metres, puts } = spot;
    const materials = [
        ...new Set(
            state.needs.flatMap(({ key }) =>
                key === "spark" ? [] : [key === "boost" ? Material.Ember : key],
            ),
        ),
    ];
    const hasPuts = materials.some((material) => (puts[material] ?? 0) > 0);
    const away = metres === null ? "Outside" : `Outside, ${metres} m`;
    const card = (
        <Stack
            gap={Gap.None}
            align={Align.Stretch}
            role="listitem"
            aria-label={isYou ? "Your spot" : `${name}'s spot`}
            className={`ll-lw-spot${isYou ? " ll-you" : ""}${isIn ? "" : " ll-out"}`}
        >
            <Row gap={Gap.None} className="ll-lw-who">
                <Text className="ll-lw-initial">
                    {(isYou ? "You" : name).charAt(0).toUpperCase()}
                </Text>
                <Text className="ll-body ll-lw-name">
                    {isYou ? "You" : name}
                </Text>
                {!isIn && hasPuts && (
                    <Text className="ll-lw-out">
                        {metres === null ? "Out" : `${metres} m`}
                    </Text>
                )}
            </Row>
            {/*  One or the other, as tall, so stepping out moves nothing:
                 what a player outside put in still shows, with their
                 distance beside their name. */}
            {isIn || hasPuts ? (
                <Row gap={Gap.None} className="ll-lw-puts">
                    {materials.map((material) => (
                        <SpotCell
                            key={material}
                            material={material}
                            count={puts[material] ?? 0}
                            isYours={isYou && isIn}
                            canPut={
                                (state.due[material] ?? 0) > 0 &&
                                (held[material] ?? 0) > 0
                            }
                            orders={orders}
                        />
                    ))}
                </Row>
            ) : (
                <Text className="ll-body ll-lw-away">{away}</Text>
            )}
        </Stack>
    );
    return isYou && isIn ? (
        <PutTarget orders={orders} className="ll-lw-drop">
            {card}
        </PutTarget>
    ) : (
        card
    );
}

/** What the fuel strip shows. */
export interface WindowFuel {
    /** The time left, such as "1 day 6 h". */
    left: string;
    isLow: boolean;
    /** Whether the light burns: out, it neither wards nor heals. */
    isLit: boolean;
    /** Embers' worth of fuel in the tank, whole and part, and what it holds
     *  full. */
    embers: number;
    capacity: number;
    /** Embers a press may feed, 0 for none. */
    canFeed: number;
    /** Embers that fill the tank, whatever the purse holds. */
    fill: number;
    /** Seconds of light the tank still has room for. */
    roomSeconds: number;
    /** Hours one ember burns. */
    hours: number;
    /** When the light ends and what a member reads before leaving the
     *  world, on a hover. */
    leaving: string;
    /** Why no empty cell takes a press now, or null where one does. */
    feedLine: string | null;
}

/** The tank as ember cells: a press on an empty one feeds up to it. */
function FuelStrip({
    fuel,
    onFeed,
}: {
    fuel: WindowFuel;
    onFeed: (embers: number) => void;
}) {
    const { embers, capacity, canFeed } = fuel;
    const whole = Math.floor(embers);
    return (
        <Row
            gap={Gap.None}
            role="group"
            aria-label={`Fuel, ${fuel.left}`}
            className={`ll-lw-fuel${fuel.isLow ? " ll-low" : ""}`}
        >
            <Icon name="flame" className="ll-lw-flame text-current" />
            <Stack gap={Gap.None} align={Align.Start} className="ll-lw-left">
                <Text className="ll-label">Fuel</Text>
                <Text
                    className="ll-number ll-lw-fuel-left"
                    title={fuel.leaving}
                >
                    {fuel.left}
                </Text>
            </Stack>
            <Row gap={Gap.None} className="ll-lw-tank">
                {Array.from({ length: capacity }, (_, index) => {
                    //  The part ember first, then each empty cell.
                    const asked = index + 1 - whole;
                    const isPart = index === whole && embers > whole;
                    const look = `ll-lw-ember${asked <= 0 ? "" : isPart ? " ll-part" : " ll-empty"}`;
                    const face =
                        asked <= 0 || isPart ? (
                            <Icon
                                name={materialNames.ember.icon}
                                className="ll-lw-glyph ll-ember"
                            />
                        ) : (
                            <Icon
                                name="plus"
                                className="ll-lw-plus text-current"
                            />
                        );
                    if (asked <= 0 || asked > canFeed)
                        return (
                            <Text key={index} className={look}>
                                {face}
                            </Text>
                        );
                    return (
                        <Button
                            key={index}
                            variant={ButtonVariant.Plain}
                            className={`${look} ll-yours`}
                            classNames={{ icon: "ll-lw-put-face" }}
                            label={`Feed ${asked} ember${asked === 1 ? "" : "s"}`}
                            onPress={() => onFeed(asked)}
                        >
                            {face}
                        </Button>
                    );
                })}
            </Row>
            <Stack gap={Gap.None} align={Align.End} className="ll-lw-fuel-note">
                <Text className="ll-body">
                    1 <EmberPicture /> = {fuel.hours} h
                </Text>
                {!fuel.isLit && (
                    <Text className="ll-body ll-lw-dark">
                        No ward, no healing
                    </Text>
                )}
            </Stack>
        </Row>
    );
}

/** The middle plate. */
export function WindowLevel({
    state,
    held,
    embers,
    fuel,
    line,
    orders,
    onFeed,
    onLevels,
    children,
}: {
    state: LanternWindowState;
    held: Readonly<Record<string, number>>;
    /** The reader's embers, carried and banked, each its own. */
    embers: { carried: number; banked: number };
    fuel: WindowFuel;
    /** The room's last refusal, or null. */
    line: string | null;
    orders: BagOrders;
    onFeed: (embers: number) => void;
    /** Opens every level, in the window's place. */
    onLevels: () => void;
    /** A dark home's pack. */
    children?: ReactNode;
}) {
    const { nextLevel, needs, spots, gives } = state;
    //  Each spot keeps its slot while the window is open. The slots drawn
    //  are kept only once React commits them, so a dropped render loses none.
    const slotsRef = useRef<(string | null)[]>([]);
    const slots = placeSpots(
        slotsRef.current,
        spots.map(({ account }) => account),
    );
    useLayoutEffect(() => {
        slotsRef.current = slots;
    });
    const needGroups = listNeedGroups(state);
    const hasSpots = needs.some(({ key }) => key !== "spark");
    return (
        <Stack
            gap={Gap.None}
            align={Align.Stretch}
            justify={Justify.Between}
            className="ll-card ll-lw-plate ll-lw-plate-level"
        >
            <LevelHead state={state} onLevels={onLevels} />
            {needGroups.map((group) => (
                <Stack key={group.label} gap={Gap.None} align={Align.Stretch}>
                    <Text className="ll-label ll-lw-section">
                        {group.label}
                    </Text>
                    <PutTarget orders={orders} className="ll-lw-drop">
                        <Row
                            gap={Gap.None}
                            align={Align.Stretch}
                            role="list"
                            aria-label={group.label}
                            className={
                                group.isDense
                                    ? "ll-lw-needs ll-lw-needs-dense"
                                    : "ll-lw-needs"
                            }
                        >
                            {group.needs.map((need) => (
                                <NeedCard
                                    key={need.key}
                                    need={need}
                                    spendable={readSpendable(need, state, held)}
                                    embers={embers}
                                />
                            ))}
                        </Row>
                    </PutTarget>
                </Stack>
            ))}
            {hasSpots && (
                <Stack gap={Gap.None} align={Align.Stretch}>
                    <Text className="ll-label ll-lw-section">Spots</Text>
                    <Row
                        gap={Gap.None}
                        align={Align.Stretch}
                        role="list"
                        className="ll-lw-spots"
                    >
                        {slots.map((account, slot) => {
                            const spot = spots.find(
                                (each) => each.account === account,
                            );
                            return spot ? (
                                <SpotCard
                                    key={spot.account}
                                    spot={spot}
                                    state={state}
                                    held={held}
                                    orders={orders}
                                />
                            ) : (
                                <Text key={`gap-${slot}`} className="ll-lw-gap">
                                    {null}
                                </Text>
                            );
                        })}
                    </Row>
                </Stack>
            )}
            {/*  A dark home is fed or packed before it rises, so its pack
                 stands in the gifts' place. */}
            {nextLevel !== null && gives.length > 0 && fuel.isLit && (
                <Stack gap={Gap.None} align={Align.Stretch}>
                    <Text className="ll-label ll-lw-section ll-lw-gives-title">
                        Level {nextLevel} gives
                    </Text>
                    <Row
                        gap={Gap.None}
                        align={Align.Stretch}
                        role="list"
                        className="ll-lw-gives ll-lw-gives-brief"
                    >
                        {gives.map((gift) => (
                            <GiftTile key={gift.key} gift={gift} isBrief />
                        ))}
                    </Row>
                </Stack>
            )}
            <Stack gap={Gap.None} align={Align.Stretch}>
                {children}
                <FuelStrip fuel={fuel} onFeed={onFeed} />
                {/*  One line for both, so neither moves the strip: the
                     room's answer stands over the tank's for its few
                     seconds. */}
                <Text
                    as="p"
                    className={`ll-body ll-lw-line${line ? "" : " ll-lw-feed"}`}
                >
                    {line ?? fuel.feedLine}
                </Text>
            </Stack>
        </Stack>
    );
}
