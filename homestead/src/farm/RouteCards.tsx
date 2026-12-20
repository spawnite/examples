import { Icon, Image, Row, Stack, Text, useWorldRead } from "@spawnite/engine";
import { FarmMap } from "./maps";
import { readRoute, RouteState, type RouteStop } from "./route";
import { routePictures } from "./routePictures";
import { RouteStepButton } from "./RouteStepButton";

/** Each map's name on its card. */
export const routeMapNames: Record<FarmMap, string> = {
    [FarmMap.Farm]: "Farm",
    [FarmMap.Village]: "Village",
    [FarmMap.Harbour]: "Harbour",
    [FarmMap.Mine]: "Mine",
    [FarmMap.MineInside]: "Mine",
    [FarmMap.Glade]: "Glade",
};

/** What `RouteCard` takes: its stop, the map before it, whether its
 *  chapter is the one that just ended, and whether it is the one the
 *  player works through now. */
interface RouteCardProps {
    stop: RouteStop;
    before: FarmMap | undefined;
    isEnded: boolean;
    isNow: boolean;
}

/** The gold of a finished step's and chapter's tick. */
const doneInk = "text-[#ffe08a]";

/** A shut map's picture: grey and dimmed, its shape still clear. */
const shutPictureClass = "opacity-40 grayscale";

/** The steps of `stop`'s chapter, each to do a press that guides to it,
 *  two columns wide where the card has the room. */
function RouteSteps({ stop }: Pick<RouteCardProps, "stop">) {
    const isShut = stop.state === RouteState.Ahead;
    return (
        //  Dimmed on a shut card, so it never reads as the next thing to do.
        <Stack
            role="list"
            gap="none"
            align="stretch"
            className={`grid gap-x-4 @lg:grid-cols-2 ${isShut ? "opacity-55" : ""}`}
        >
            {stop.steps.map((step) =>
                step.isDone || step.isComing ? (
                    //  The gap and the padding a step's button takes, so the
                    //  names line up; the mark stands on a wrapped name's
                    //  first line.
                    <Row
                        key={step.name}
                        role="listitem"
                        gap="none"
                        align="baseline"
                        className={`min-h-9 gap-2 px-1 py-2 ${step.isComing ? "opacity-55" : ""}`}
                    >
                        {step.isDone ? (
                            <Icon
                                name="check"
                                label="Done"
                                className={`size-3 shrink-0 ${doneInk}`}
                            />
                        ) : (
                            <Text
                                size="xs"
                                aria-label="Coming in an update"
                                className="w-3 text-[#c99a4a]"
                            >
                                ○
                            </Text>
                        )}
                        <Text
                            size="sm"
                            className={`text-inherit ${step.isDone ? "opacity-70" : ""}`}
                        >
                            {step.name}
                        </Text>
                    </Row>
                ) : (
                    <Row key={step.name} role="listitem">
                        <RouteStepButton step={step} />
                    </Row>
                ),
            )}
        </Stack>
    );
}

/** Where `stop` stands, in one line: running, its steps coming in an
 *  update, or what opens it. */
function RouteMark({ stop, before }: Pick<RouteCardProps, "stop" | "before">) {
    const { state, steps } = stop;
    return (
        <>
            {state === RouteState.Running && (
                <Row gap="xs" className="shrink-0">
                    <Icon name="check" className={`size-4 ${doneInk}`} />
                    <Text size="sm" className={doneInk}>
                        Complete
                    </Text>
                </Row>
            )}
            {steps.some(({ isComing }) => isComing) && (
                <Text size="sm" className="text-inherit opacity-70">
                    Its steps come in an update
                </Text>
            )}
            {state === RouteState.Ahead && before && (
                <Row gap="xs" className="min-w-0">
                    <Icon
                        name="lock"
                        label="Locked"
                        className="size-4 shrink-0 text-[#ffe08a] opacity-70"
                    />
                    <Text size="sm" className="text-inherit opacity-70">
                        {`Opens when the ${routeMapNames[before].toLowerCase()} runs`}
                    </Text>
                </Row>
            )}
        </>
    );
}

//  Hades' and Slay the Spire's maps show the run's next room large and
//  the rooms behind small: the route gives a map with steps to do the
//  room its picture and list need, and a map with one fact a line.
/** One map on the route: a wide card with its picture, its chapter and
 *  its steps where it lists any or the route focuses it, otherwise a
 *  short one with its picture, its name and where it stands, three to a
 *  row where the route has the room. */
function RouteCard({ stop, before, isEnded, isNow }: RouteCardProps) {
    const { map, title, state, steps, isHere, isFocus } = stop;
    const isShut = state === RouteState.Ahead;
    const isWide = isFocus || steps.length > 0;
    const ringClass = isFocus
        ? "border-[#ffe08a] bg-black/30"
        : isEnded
          ? "border-transparent bg-[#ffe08a]/10"
          : "border-transparent bg-black/20";
    const name = (
        <Row gap="sm" className="items-baseline">
            <Text
                size={isWide ? "lg" : "base"}
                className="font-bold text-inherit"
            >
                {routeMapNames[map]}
            </Text>
            {isNow && (
                <Text
                    size="xs"
                    className="rounded-sm bg-[#ffe08a] px-1.5 font-bold uppercase tracking-wide text-[#2a1a10]"
                >
                    Now
                </Text>
            )}
        </Row>
    );
    if (!isWide)
        return (
            <Row
                role="listitem"
                aria-label={routeMapNames[map]}
                aria-current={isHere ? "location" : undefined}
                gap="sm"
                className={`min-w-0 rounded-md border-2 p-1.5 @xl/route:col-span-2 ${ringClass}`}
            >
                <Image
                    src={routePictures[map]}
                    label=""
                    className={`aspect-[16/9] w-16 shrink-0 rounded-sm object-cover ${isShut ? shutPictureClass : ""}`}
                />
                <Stack gap="none" align="start" className="min-w-0 flex-1">
                    {/*  A running map's chapter title says it runs, so the
                         card keeps the mark alone. */}
                    <Row
                        gap="none"
                        className={`min-w-0 flex-wrap items-baseline gap-x-2 ${isShut ? "opacity-70" : ""}`}
                    >
                        {name}
                        {state !== RouteState.Running && (
                            <Text size="sm" className="text-inherit">
                                {title}
                            </Text>
                        )}
                    </Row>
                    <Row gap="sm" className="min-w-0 flex-wrap">
                        <RouteMark stop={stop} before={before} />
                    </Row>
                </Stack>
            </Row>
        );
    return (
        <Stack
            role="listitem"
            aria-label={routeMapNames[map]}
            aria-current={isHere ? "location" : undefined}
            gap="none"
            align="stretch"
            className={`min-w-0 gap-3 rounded-md border-2 p-3 @xl/route:col-span-6 @xl/route:flex-row ${ringClass}`}
        >
            {/*  Beside the steps where the route is wide. A narrow route
                 shows the thumbnail by the name instead, so the name and
                 the first steps stand in view as the card opens. */}
            <Image
                src={routePictures[map]}
                label=""
                className={`hidden w-56 shrink-0 self-stretch rounded-sm object-cover @xl/route:block ${isShut ? shutPictureClass : ""}`}
            />
            <Stack
                gap="xs"
                align="stretch"
                className="@container min-w-0 flex-1"
            >
                <Row gap="sm">
                    <Image
                        src={routePictures[map]}
                        label=""
                        className={`aspect-[16/9] w-16 shrink-0 rounded-sm object-cover @xl/route:hidden ${isShut ? shutPictureClass : ""}`}
                    />
                    <Stack
                        gap="none"
                        align="stretch"
                        className={`min-w-0 ${isShut ? "opacity-70" : ""}`}
                    >
                        {name}
                        <Text size="sm" className="text-inherit">
                            {title}
                        </Text>
                    </Stack>
                </Row>
                {steps.length > 0 && <RouteSteps stop={stop} />}
                <Row gap="sm" className="flex-wrap empty:hidden">
                    <RouteMark stop={stop} before={before} />
                </Row>
            </Stack>
        </Stack>
    );
}

/** What `RouteCards` takes: whether the route shows at a chapter's end,
 *  and the map whose chapter just ended there. */
export interface RouteCardsProps {
    isEnd?: boolean;
    ended?: FarmMap;
}

/** The route of the four maps, in its order: a map with steps across the
 *  whole route, and the others three to a row where it has the room. */
export function RouteCards({ isEnd = false, ended }: RouteCardsProps) {
    const stops = useWorldRead((world) => readRoute(world, { isEnd }));
    const now = stops.find(({ state }) => state === RouteState.Now)?.map;
    //  The list's columns follow its own width, which the wrap measures.
    //  Its one column on a narrow route is named, since the Stack's start
    //  justify would otherwise shrink an unnamed one to its widest card.
    return (
        <Stack align="stretch" className="@container/route w-full">
            <Stack
                role="list"
                aria-label="Route"
                gap="none"
                align="stretch"
                className="grid w-full grid-cols-1 gap-1.5 @xl/route:grid-cols-6"
            >
                {stops.map((stop, index) => (
                    <RouteCard
                        key={stop.map}
                        stop={stop}
                        before={stops[index - 1]?.map}
                        isEnded={stop.map === ended}
                        isNow={stop.map === now}
                    />
                ))}
            </Stack>
        </Stack>
    );
}
