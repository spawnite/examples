import {
    engineActions,
    Icon,
    Image,
    InputPrompt,
    readInteractKeyLabel,
    InputType,
    InteractPrompt,
    Row,
    Stack,
    Text,
    useCharacter,
    useEntity,
    useEvent,
    useMachineState,
    useSettings,
    isMotionReduced,
    usePreferredInput,
    useTrait,
    useWallet,
} from "@spawnite/engine";
import type { Entity } from "@spawnite/engine/core";
import { useItemCount } from "@spawnite/engine/inventory";
import { palette } from "@spawnite/ui";
import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import {
    noPicture,
    readCount,
    readCountClass,
    type CountName,
} from "./countLooks";
import { FarmItem, isFarmItem } from "./items";
import { coinName } from "./Pickups";
import {
    BuildStageRefusedEvent,
    BuildStageTrait,
    formatWorkshopCost,
    readNextStageCost,
    usePulse,
    WorkshopMachine,
    type BuildStage,
    type WorkshopCost,
} from "../kits/diorama-village";
import { PressRefusedEvent } from "./plot";
import { farmPressPromptClass } from "./prompt";

/** A price board's look while the wallet is short of its price: faint
 *  and its word muted, as Hay Day greys a button it cannot take. A press's
 *  own plate stays at full strength, since a short moment is when the
 *  player reads it. */
export const shortPromptClass = "opacity-70 text-[#d9c9a6]";

/** A refused press's shake: pixels to each side in turn, and its
 *  milliseconds. */
const refusalShake = { pixels: [0, -7, 7, -5, 5, -2, 0], milliseconds: 420 };
const shakeFrames = refusalShake.pixels.map((pixels) => ({
    transform: `translateX(${pixels}px)`,
}));

/** Shakes `element` side to side, as the kit's bag pulses, unless motion
 *  is reduced. */
export function shakeRefused(element: HTMLElement | null) {
    if (isMotionReduced(useSettings.getState())) return;
    //  jsdom draws no animation.
    element?.animate?.(shakeFrames, {
        duration: refusalShake.milliseconds,
        easing: "ease-out",
    });
}

/** The words a priced press is read out by: what it pays, and the
 *  coins held while they fall short, such as "Buy for 100, 40 held". */
export const readPricedWord = (word: string, coins: number, price: number) =>
    coins < price
        ? `${word} for ${price}, ${coins} held`
        : `${word} for ${price}`;

/** The coins held over a price while they fall short, such as 40/100,
 *  and the price alone once they cover it. */
export const readPriceCount = (coins: number, price: number) =>
    coins < price ? `${coins}/${price}` : `${price}`;

/** Which of a build's stages the next press pays, such as "1 of 5", or
 *  none for a build of one stage, whose cost is its whole price. */
export const formatStageLabel = ({
    stage,
    buildStages,
}: Pick<BuildStage, "stage" | "buildStages">) =>
    buildStages > 1 ? `${stage + 1} of ${buildStages}` : null;

/** What `readStageWords` takes: the stage a press pays, its share, and
 *  what the player lacks of it, none where they hold it all. */
export interface StageWordsOptions {
    build: Pick<BuildStage, "stage" | "buildStages">;
    share: WorkshopCost;
    shortfall: WorkshopCost | null;
}

/** The words a staged build's press is read out by: the stage it pays,
 *  what that stage takes, and what the player lacks of it while short,
 *  such as "Repair · 2 of 5 · 20 coins, 2 wood, short 1 wood". */
export function readStageWords(
    word: string,
    { build, share, shortfall }: StageWordsOptions,
) {
    const stageLabel = formatStageLabel(build);
    const words = [
        word,
        ...(stageLabel ? [stageLabel] : []),
        formatWorkshopCost(share),
    ].join(" · ");
    return shortfall
        ? `${words}, short ${formatWorkshopCost(shortfall)}`
        : words;
}

/** Seconds a refused press's lack reads on its counts. */
const lackSeconds = 1.6;

/** A lacking count's look: bold, so the moment reads with motion
 *  reduced too. */
const lackingClass = "font-bold";

/** How a press point is pressed: the cap the game's controls give every
 *  plate, Click for a mouse, hidden on a touch screen, where a tap on the
 *  plate needs no word, or the pad's button while a pad is in hand. */
export function PromptKey() {
    const isPad = usePreferredInput() === InputType.Gamepad;
    if (isPad) return <InputPrompt input={engineActions.interact} />;
    return (
        <Text as="span" className={`${palette.hudKey} pointer-coarse:hidden`}>
            {readInteractKeyLabel()}
        </Text>
    );
}

/** What `CostCount` takes: the count's name, what the player holds of it
 *  and what a press takes, its refusals so far, each of which pulses it,
 *  and what the last refusal lacked of it while that reads. */
interface CostCountProps {
    name: CountName;
    held: number;
    need: number;
    /** @defaultValue `0` */
    refusals?: number;
    lack?: number;
}

/** One thing a press takes: its picture, and its need alone with a tick
 *  while the player holds it, or the count held over it in the short
 *  colour while not. It pulses at each refusal that lacked it, and reads what that
 *  refusal lacked, such as "2 more", for a moment after. */
function CostCount({ name, held, need, refusals = 0, lack }: CostCountProps) {
    const ref = usePulse(refusals);
    const { image, label } = readCount(name);
    const isLacking = lack !== undefined && lack > 0;
    return (
        <Row ref={ref} gap="xs" className="items-center">
            <Image
                src={image ?? noPicture}
                label={label}
                className="size-6 [image-rendering:pixelated]"
            />
            <Text
                as="span"
                className={`tabular-nums text-inherit ${isLacking ? `${lackingClass} ${readCountClass(0, lack)}` : held < need ? readCountClass(held, need) : ""}`}
            >
                {isLacking ? `${lack} more` : readPriceCount(held, need)}
            </Text>
            {!isLacking && held >= need && (
                <Icon
                    name="check"
                    label="Enough"
                    className={`size-4 ${readCountClass(held, need)}`}
                />
            )}
        </Row>
    );
}

/** What `ItemCost` takes: the item, and the rest of a count but what the
 *  bag holds, which it reads. */
export interface ItemCostProps extends Omit<CostCountProps, "name" | "held"> {
    item: FarmItem;
}

/** One item a press takes, counted against the player's bag. */
export function ItemCost({ item, ...count }: ItemCostProps) {
    return <CostCount name={item} held={useItemCount(item)} {...count} />;
}

/** What `PlateLines` takes: the word, what a press costs, and the ref a
 *  refusal shakes. */
interface PlateLinesProps {
    word: string;
    costs: ReactNode[];
    ref?: Ref<HTMLDivElement>;
    /** No press works here now, so the plate shows no key. */
    pressless?: boolean;
}

//  Hay Day's and Stardew Valley's build cards name the building over its
//  materials, so the action reads first and the plate stays narrow.
/** A press's plate: the key and the word on the first line, and what a
 *  press costs, where it costs anything, on a line centred under it. */
function PlateLines({ word, costs, ref, pressless }: PlateLinesProps) {
    return (
        <Stack ref={ref} gap="xs">
            <Row gap="xs">
                {!pressless && <PromptKey />}
                {word}
            </Row>
            {costs.length > 0 && <Row gap="xs">{costs}</Row>}
        </Stack>
    );
}

/** What `PromptFace` takes: the word, and the coins a press pays where it
 *  pays any. */
export interface PromptFaceProps {
    word: string;
    price?: number;
    /** The face, which a refusal shakes. */
    ref?: Ref<HTMLDivElement>;
}

/** A priced prompt's inside: the key and the word, and under them the coin
 *  with the price, the coins held over it in the short colour while the
 *  wallet falls short. It forwards its ref, which a refusal shakes. */
export function PromptFace({ word, price, ref }: PromptFaceProps) {
    const coins = useWallet().coins;
    return (
        <PlateLines
            ref={ref}
            word={word}
            costs={
                price === undefined
                    ? []
                    : [
                          <CostCount
                              key={coinName}
                              name={coinName}
                              held={coins}
                              need={price}
                          />,
                      ]
            }
        />
    );
}

/** What `PricedPrompt` takes. */
export interface PricedPromptProps {
    /** What a press does, such as "Buy". */
    word: string;
    /** The coins a press pays. */
    price: number;
    /** Metres over the press point the prompt stands. */
    promptHeight: number;
}

//  Hay Day greys a purchase the player cannot afford and shows the coins
//  it takes in red; Stardew Valley's shop greys the price. The prompt
//  here keeps its press live, so a press short of the price is refused
//  and answers, and reads short at a glance before it.
/** A press point's prompt for a press that pays a price: the key, the
 *  word, the coin and the price, the coins held over the price in the
 *  short colour while the wallet is short of it, and shaking when a press
 *  is refused. */
export function PricedPrompt({ word, price, promptHeight }: PricedPromptProps) {
    const shakeRef = useRef<HTMLDivElement>(null);
    const character = useCharacter();
    useEvent(
        PressRefusedEvent,
        ({ record: { by } }) => {
            if (by === character) shakeRefused(shakeRef.current);
        },
        { entity: useEntity() },
    );
    return (
        <InteractPrompt
            className={farmPressPromptClass}
            promptHeight={promptHeight}
        >
            <PromptFace ref={shakeRef} word={word} price={price} />
        </InteractPrompt>
    );
}

/** What `BuiltFace` takes: the word, and the built workshop it stands
 *  on. */
export interface BuiltFaceProps {
    word: string;
    site: Entity;
}

/** A built workshop's prompt: the key and the word, shaking when a press
 *  comes while its last stage still rises, as the site's plate shook.
 *  While a batch works it shows the word alone, since no press takes it
 *  until the batch is done. */
export function BuiltFace({ word, site }: BuiltFaceProps) {
    const shakeRef = useRef<HTMLDivElement>(null);
    const character = useCharacter();
    useEvent(
        BuildStageRefusedEvent,
        ({ record: { by } }) => {
            if (by === character) shakeRefused(shakeRef.current);
        },
        { entity: site },
    );
    const isWorking = useMachineState(WorkshopMachine, site) === "working";
    return (
        <PlateLines
            ref={shakeRef}
            word={word}
            costs={[]}
            pressless={isWorking}
        />
    );
}

/** What a refused press lacked of each count, by its name. */
type Lacks = Partial<Record<CountName, number>>;

/** A stage's refusals: each count's so far, which pulse it, and what the
 *  last lacked while it reads, at the stage it was refused at. */
interface StageRefusals {
    counts: Lacks;
    lacks: Lacks | null;
    stage?: number;
}

const noRefusals: StageRefusals = { counts: {}, lacks: null };

/** What `StageFace` takes: the word, and the site whose next stage a
 *  press pays. */
export interface StageFaceProps {
    word: string;
    site: Entity;
}

//  Hay Day's building site lists every material its next step takes, each
//  with what the barn holds over the need, and marks the ones short. A
//  stage here shows the same on its press's own plate, so no card of the
//  cost stands apart from the press, and a refusal points at what it
//  lacked.
/** The inside of a staged build's prompt, a workshop's or a house's: the
 *  key and the word, and under them everything its next stage takes, the
 *  coins and each item, each the count held over its need while short. A
 *  press the stage turned away shakes it, pulses each count it lacked and
 *  reads how many more of each for a moment. */
export function StageFace({ word, site }: StageFaceProps) {
    const character = useCharacter();
    const coins = useWallet().coins;
    const shakeRef = useRef<HTMLDivElement>(null);
    const [refusals, setRefusals] = useState<StageRefusals>(noRefusals);
    //  Read for its rerender as the stage rises.
    const build = useTrait(site, BuildStageTrait);
    const stage = build?.stage;
    const share = readNextStageCost(site);
    useEvent(
        BuildStageRefusedEvent,
        ({ record: { by, coins: coinsShort, items } }) => {
            if (by !== character) return;
            shakeRefused(shakeRef.current);
            const lacks: Lacks = {};
            const names: CountName[] = [];
            for (const [item, count] of Object.entries(items))
                if (isFarmItem(item)) {
                    lacks[item] = count;
                    names.push(item);
                }
            if (coinsShort > 0) {
                lacks[coinName] = coinsShort;
                names.push(coinName);
            }
            setRefusals(({ counts }) => {
                const next = { ...counts };
                for (const name of names) next[name] = (next[name] ?? 0) + 1;
                return { counts: next, lacks, stage };
            });
        },
        { entity: site },
    );
    useEffect(() => {
        if (!refusals.lacks) return;
        const timer = setTimeout(
            () => setRefusals(({ counts }) => ({ counts, lacks: null })),
            lackSeconds * 1000,
        );
        return () => clearTimeout(timer);
    }, [refusals]);
    //  A stage raised since the refusal takes another share.
    const lacks = refusals.stage === stage ? refusals.lacks : null;
    const costs = share
        ? Object.entries(share.items).map(([item, need]) =>
              isFarmItem(item) ? (
                  <ItemCost
                      key={item}
                      item={item}
                      need={need}
                      refusals={refusals.counts[item]}
                      lack={lacks?.[item]}
                  />
              ) : (
                  //  An item with no farm picture, which no build of the
                  //  farm's takes, still reads in words.
                  <Text key={item} as="span">
                      {formatWorkshopCost({
                          coins: 0,
                          items: { [item]: need },
                      })}
                  </Text>
              ),
          )
        : [];
    if (share && share.coins > 0)
        costs.unshift(
            <CostCount
                key={coinName}
                name={coinName}
                held={coins}
                need={share.coins}
                refusals={refusals.counts[coinName]}
                lack={lacks?.[coinName]}
            />,
        );
    //  Hay Day's site counts its steps beside their materials; the stage
    //  rides first on the cost's line, so the book's whole price and this
    //  share read as one.
    const stageLabel = build && formatStageLabel(build);
    if (stageLabel && costs.length > 0)
        costs.unshift(
            <Text key="stage" as="span" className="text-inherit opacity-80">
                {stageLabel}
            </Text>,
        );
    return <PlateLines ref={shakeRef} word={word} costs={costs} />;
}
