import {
    Button,
    ButtonVariant,
    Modal,
    ModalVariant,
    Row,
    sendCommand,
    Stack,
    takeInput,
    Text,
    useTrait,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import { domAnimation, LazyMotion, m } from "motion/react";
import { useEffect } from "react";
import { WelcomeBackTrait } from "./closedTime";
import { farm } from "./farm.plugin";
import { readGoalWords } from "./goalPlate";
import { GuideStep, GuideTrait, readShownGuideStep } from "./guide";
import { FarmItem } from "./items";
import { MomentsTrait, WelcomeChoice } from "./moments";
import { cardButtonClass, cardPaneClass } from "./WelcomeBack";

//  Satisfactory offers a returning player its new onboarding or a skip,
//  once. This card stands over the map on the first load after the
//  chapters, as the night's card does, with play waiting behind it. The
//  time-away card stands first where the load paid one, so the two never
//  stack. The engine's `cancel` does what Skip does, since How to play's
//  "Replay lessons" brings back whatever Skip passes.

const title = "Goals and a book";

/** The secondary button, beside the main one: the rim's wood. */
export const skipButtonClass =
    "min-h-[44px] rounded-md border-2 border-[#c99a4a] bg-[#2a1a10] px-(--farm-button-padding) text-base font-semibold text-[#fff1cf] shadow-[0_2px_0_#1a0f08]";

/** How the card and its buttons appear: grown from the screen's middle
 *  with a short spring. */
const growFromMiddle = {
    initial: { scale: 0 },
    animate: { scale: 1 },
    transition: { type: "spring", duration: 0.3, bounce: 0.3 },
} as const;

/** Whether the welcome card stands: due, once the guide has read the
 *  land, so its next step is the land's, and after the time-away card. */
export function useIsWelcomeShown() {
    const world = useWorld();
    const isDue = !!useTrait(world, MomentsTrait)?.isWelcomeDue;
    const isLandRead = !!useTrait(world, GuideTrait)?.isLandRead;
    const isAwayShown = !!useTrait(world, WelcomeBackTrait)?.isShown;
    return isDue && isLandRead && !isAwayShown;
}

/** The card that greets a player whose farm came from before the
 *  chapters: that their farm is as they left it, their next step, and
 *  the tour or a skip. */
export function WelcomeCard() {
    const world = useWorld();
    const isShown = useIsWelcomeShown();
    const step = useWorldRead(() => readShownGuideStep(world));
    const choose = (choice: WelcomeChoice) =>
        void sendCommand(world, farm.commands.endWelcome, { choice });
    //  The engine's `cancel` skips, and a tap beside the card does not.
    useEffect(() => (isShown ? takeInput() : undefined), [isShown]);
    //  The crop names only the first loop's steps, long passed.
    const next =
        step === GuideStep.Done
            ? null
            : readGoalWords(step, FarmItem.Wheat).title;
    return (
        <Modal
            open={isShown}
            title={title}
            //  The farm's clock and its ships wait behind it, as the night
            //  card holds the morning. A tap beside it skips nothing.
            pause
            variant={ModalVariant.Bare}
            onCancel={() => choose(WelcomeChoice.Skip)}
            //  In the actions row, outside the pane that scrolls on a short
            //  screen, so a focused button's ring shows whole.
            actions={
                isShown && (
                    <LazyMotion features={domAnimation}>
                        <m.div {...growFromMiddle}>
                            <Row gap="base">
                                <Button
                                    variant={ButtonVariant.Plain}
                                    onPress={() => choose(WelcomeChoice.Tour)}
                                    className={cardButtonClass}
                                >
                                    Show me around
                                </Button>
                                <Button
                                    variant={ButtonVariant.Plain}
                                    onPress={() => choose(WelcomeChoice.Skip)}
                                    className={skipButtonClass}
                                >
                                    Skip
                                </Button>
                            </Row>
                        </m.div>
                    </LazyMotion>
                )
            }
        >
            {isShown && (
                <LazyMotion features={domAnimation}>
                    {/*  It grows from the screen's middle, where it stands,
                         as the time-away card does. */}
                    <m.div
                        {...growFromMiddle}
                        className="w-[min(26rem,calc(100vw-2rem))]"
                    >
                        <Stack
                            gap="lg"
                            align="stretch"
                            className={cardPaneClass}
                        >
                            <Text
                                aria-hidden
                                className="font-display text-2xl text-[#ffe08a]"
                            >
                                {title}
                            </Text>
                            <Text className="text-inherit">
                                Your farm is as you left it.
                            </Text>
                            {next && (
                                <Row
                                    gap="sm"
                                    className="rounded-md border-2 border-[#c99a4a]/70 bg-[#1a0f08]/40 px-3 py-2"
                                >
                                    <Text className="text-inherit opacity-70">
                                        Next
                                    </Text>
                                    <Text className="font-semibold text-inherit">
                                        {next}
                                    </Text>
                                </Row>
                            )}
                        </Stack>
                    </m.div>
                </LazyMotion>
            )}
        </Modal>
    );
}
