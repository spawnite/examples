import {
    Counter,
    InteractChoiceTrait,
    Panel,
    Row,
    Slot,
    Stack,
    useCharacter,
    usePlayer,
    useTrait,
    type Entity,
} from "@spawnite/engine";
import { countItem, InventoryTrait } from "@spawnite/engine/inventory";
import {
    pickWorkshopGood,
    readGoodInputs,
    WorkshopTrait,
    type WorkshopGood,
} from "../kits/diorama-village";
import { GoodButton } from "./GoodButton";
import { readCount, readCountClass } from "./countLooks";
import { itemNames, isFarmItem } from "./items";
import { farmPanelClass } from "./prompt";
import { farmWorkshops } from "./workshops";

//  A built workshop that makes more than one good lists each with what
//  one takes, the one a press would make lit, as Hay Day's bakery lists
//  its goods; here the bag picks rather than a tap, as Stardew's keg
//  does. An unbuilt one's cost stands on its press's prompt.

//  A phone's screen keeps the card low, clear of the character at its
//  middle, in the row the stick and the buttons leave between them: each
//  good's name goes and its picture stays. Held sideways and wide enough
//  for two columns between the stick and the buttons, about 800 px, its
//  rows stand two by two, so it stays short. Narrower, it keeps only the
//  good a press would make, and the book keeps the rest. Written whole,
//  as Tailwind finds a class only as it stands in the source. The short
//  screen is the one `useIsShortScreen` reads.
/** A good's name, which a phone leaves out. */
const goodNameClass = "max-sm:hidden [@media(max-height:540px)]:hidden";
/** The card's rows, two by two on a short screen wide enough. */
const rowsClass =
    "[@media(max-height:540px)_and_(min-width:800px)]:grid [@media(max-height:540px)_and_(min-width:800px)]:grid-cols-2 [@media(max-height:540px)_and_(min-width:800px)]:gap-x-10";
/** A good a press would not make: dimmed, and left out on a short
 *  screen too narrow for two columns. */
const otherGoodClass =
    "opacity-50 [@media(max-height:540px)_and_(max-width:799.98px)]:hidden";

const recipesByName = new Map(
    farmWorkshops.map((recipe) => [recipe.name, recipe]),
);

/** At a built workshop that makes several goods, while the player
 *  stands at its door, each good and what one takes. */
export function WorkshopPanel() {
    const choice = useTrait(usePlayer(), InteractChoiceTrait);
    const workshop = choice?.interactable ?? undefined;
    const record = useTrait(workshop, WorkshopTrait);
    const character = useCharacter();
    //  Read for its rerender: the bag the counts below read.
    useTrait(character, InventoryTrait);
    const recipe = record && recipesByName.get(record.recipe);
    if (record?.state !== "idle" || !recipe?.alsoMakes?.length || !character)
        return null;
    return (
        <Panel slot={Slot.Bottom} className="w-max max-w-[calc(100vw-1rem)]">
            <Stack
                gap="xs"
                className={`${farmPanelClass} px-2 py-1.5 ${rowsClass}`}
            >
                {[...recipe.alsoMakes, recipe].map((good) => (
                    <GoodRow
                        key={good.name}
                        good={good}
                        isNext={good === pickWorkshopGood(character, recipe)}
                        character={character}
                    />
                ))}
            </Stack>
        </Panel>
    );
}

/** What `GoodRow` takes: the good, whether a press would make it, and
 *  the character whose bag it counts. */
interface GoodRowProps {
    good: WorkshopGood;
    isNext: boolean;
    character: Entity;
}

/** One good a workshop makes: its picture and name, and each input's
 *  picture with what the player has over what one takes, dimmed unless
 *  a press would make it. A press on any of them opens its page in the
 *  book. */
function GoodRow({ good, isNext, character }: GoodRowProps) {
    const { item } = good.output;
    if (!isFarmItem(item)) return null;
    return (
        <Row gap="lg" className={isNext ? undefined : otherGoodClass}>
            <GoodButton item={item} className="min-h-[44px]">
                <Counter
                    {...readCount(item)}
                    value={itemNames[item].one}
                    size="sm"
                    classNames={{ value: goodNameClass }}
                />
            </GoodButton>
            {readGoodInputs(good).map(({ item: input, count: needs }) => {
                if (!isFarmItem(input)) return null;
                const held = countItem(character, input);
                return (
                    <GoodButton
                        key={input}
                        item={input}
                        detail={`${Math.min(held, needs)} of ${needs}`}
                        className="min-h-[44px]"
                    >
                        <Counter
                            {...readCount(input)}
                            value={`${Math.min(held, needs)}/${needs}`}
                            size="sm"
                            classNames={{ value: readCountClass(held, needs) }}
                        />
                    </GoodButton>
                );
            })}
        </Row>
    );
}
