import {
    Button,
    ButtonVariant,
    Icon,
    sendCommand,
    Text,
    useWorld,
} from "@spawnite/engine";
import { MapPin } from "lucide-react";
import { m } from "motion/react";
import { closeBook, closeChapterEnd } from "./bookStore";
import { farm } from "./farm.plugin";
import type { RouteStep } from "./route";

/** The ink of the step the guide leads to: the marker's gold. */
const guidedInk = "#ffe08a";

/** What `RouteStepButton` takes: the step, not done and not coming. */
export interface RouteStepButtonProps {
    step: RouteStep;
}

//  WoW's and Genshin Impact's quest logs track a quest at a press on its
//  line and mark it tracked; here the step's ring turns into the guide's
//  pin, gold, growing from where the ring stood.
/** A step of the route to do: a press closes the book and makes the
 *  guide lead to it, across maps, and a press on the step it leads to
 *  stops it. A reader hears what it waits on, where a press leads to
 *  another step first. */
export function RouteStepButton({ step }: RouteStepButtonProps) {
    const world = useWorld();
    const { name, end, isGuided = false, isCurrent = false, waitsOn } = step;
    const label = isCurrent ? `${name}, current step` : name;
    return (
        <Button
            variant={ButtonVariant.Plain}
            label={waitsOn ? `${label}, waits on ${waitsOn}` : label}
            //  Left out while off: an off toggle dims, and a step to do is
            //  no step turned off.
            pressed={isGuided || undefined}
            ink={isGuided ? guidedInk : undefined}
            onPress={() => {
                void sendCommand(world, farm.commands.trackStep, {
                    step: end,
                });
                if (isGuided) return;
                closeBook();
                closeChapterEnd();
            }}
            className={`min-h-9 w-full justify-start rounded-sm px-1 text-sm font-normal ${
                isGuided ? "bg-[#ffe08a]/15" : "hover:bg-black/20"
            }`}
            classNames={{ icon: "w-full items-baseline gap-2 text-left" }}
        >
            {isGuided ? (
                <m.span
                    className="flex w-3 origin-left"
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                >
                    <Icon name={MapPin} className="size-3.5 fill-current/35" />
                </m.span>
            ) : (
                <Text
                    size="xs"
                    className={`w-3 ${isCurrent ? "text-[#ffe08a]" : "text-[#c99a4a]"}`}
                >
                    {isCurrent ? "●" : "○"}
                </Text>
            )}
            <Text
                size="sm"
                className={`min-w-0 text-inherit ${isCurrent ? "font-bold" : ""}`}
            >
                {name}
            </Text>
        </Button>
    );
}
