import {
    Hud,
    Panel,
    PanelVariant,
    readGameSeconds,
    Slot,
    Text,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import { sendCommand } from "@spawnite/engine/core";
import { AnimatePresence, domAnimation, LazyMotion, m } from "motion/react";
import { useEffect, useRef } from "react";
import { farm } from "./farm.plugin";
import { gladeTitle } from "./gladeThoughts";
import { GuideMoment, isMomentWaiting } from "./moments";
import { farmPromptClass } from "./prompt";

/** Where the card stands. */
enum TitlePhase {
    Hidden = "hidden",
    Shown = "shown",
    /** Its seconds are over, so its end is sent. */
    Over = "over",
}

/** The game's name and the story's one line at the top of a new farm's
 *  glade: it grows in as the glade opens and stands `gladeTitle.seconds`
 *  of game time, or until the player's first move, which the moment's
 *  rule reads. It shows once a farm, as the guide's moments keep it.
 *  The move coach's veil blurs the glade behind it, keeping the card
 *  clear by its `data-glade-title` mark. */
export function GladeTitle() {
    const world = useWorld();
    //  Game time, so a paused menu holds the card with the world.
    const shownAtRef = useRef<number | null>(null);
    const phase = useWorldRead(() => {
        if (!isMomentWaiting(world, GuideMoment.Title)) {
            shownAtRef.current = null;
            return TitlePhase.Hidden;
        }
        const now = readGameSeconds(world);
        shownAtRef.current ??= now;
        return now - shownAtRef.current < gladeTitle.seconds
            ? TitlePhase.Shown
            : TitlePhase.Over;
    });
    useEffect(() => {
        if (phase !== TitlePhase.Over) return;
        void sendCommand(world, farm.commands.endCue, {
            moment: GuideMoment.Title,
        });
    }, [phase, world]);
    const isShown = phase === TitlePhase.Shown;
    return (
        <Hud>
            <LazyMotion features={domAnimation}>
                <Panel
                    slot={Slot.Top}
                    variant={PanelVariant.Bare}
                    className="pointer-events-none mt-[12vh] items-center [@media(max-height:480px)]:mt-0"
                >
                    <AnimatePresence>
                        {isShown && (
                            <m.div
                                key="title"
                                data-glade-title
                                initial={{ scale: 0 }}
                                animate={{ scale: 1 }}
                                exit={{ scale: 0 }}
                                transition={{
                                    type: "spring",
                                    duration: 0.45,
                                    bounce: 0.25,
                                }}
                                className={`${farmPromptClass} flex origin-center flex-col items-center gap-1.5 px-8 py-4 text-center max-sm:px-5 [@media(max-height:480px)]:py-2`}
                            >
                                <Text className="font-display text-6xl leading-none text-[#ffe08a] drop-shadow-[0_3px_0_#1a0f08] max-sm:text-5xl [@media(max-height:480px)]:text-4xl">
                                    {gladeTitle.name}
                                </Text>
                                <Text
                                    size="lg"
                                    className="whitespace-nowrap text-inherit italic"
                                >
                                    {gladeTitle.line}
                                </Text>
                            </m.div>
                        )}
                    </AnimatePresence>
                </Panel>
            </LazyMotion>
        </Hud>
    );
}
