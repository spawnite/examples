import {
    Button,
    ButtonVariant,
    Panel,
    Row,
    Slot,
    Stack,
    Text,
} from "@spawnite/engine";
import { farmPromptClass } from "../farm/prompt";
import { cardButtonClass } from "../farm/WelcomeBack";
import { skipButtonClass } from "../farm/WelcomeCard";

//  An ask stands where the trade window will, in its look, so a yes opens
//  the window in the same place.

/** What `TradeAsk` takes. */
export interface TradeAskProps {
    partnerName: string;
    /** Whether the local player asked, and waits on the answer. */
    isAsker: boolean;
    /** Called with the answer of the player asked. */
    onAnswer: (accept: boolean) => void;
    /** Called by the asker's Cancel. */
    onCancel: () => void;
}

/** A trade asked and not yet answered: the asked player's yes or no, or
 *  the asker's wait with a Cancel. */
export function TradeAsk({
    partnerName,
    isAsker,
    onAnswer,
    onCancel,
}: TradeAskProps) {
    return (
        <Panel slot={Slot.Bottom} className="items-center gap-2">
            <Stack
                align="center"
                className={`${farmPromptClass} bg-[#2a1a10]/95 px-4 py-2.5`}
            >
                <Text className="font-display text-lg text-[#ffe08a]">
                    {isAsker
                        ? `Waiting for ${partnerName}`
                        : `${partnerName} wants to trade`}
                </Text>
            </Stack>
            <Row gap="sm" justify="center">
                {isAsker ? (
                    <Button
                        variant={ButtonVariant.Plain}
                        onPress={onCancel}
                        className={skipButtonClass}
                    >
                        Cancel
                    </Button>
                ) : (
                    <>
                        <Button
                            variant={ButtonVariant.Plain}
                            onPress={() => onAnswer(false)}
                            className={skipButtonClass}
                        >
                            No thanks
                        </Button>
                        <Button
                            variant={ButtonVariant.Plain}
                            onPress={() => onAnswer(true)}
                            className={`${cardButtonClass} min-w-32`}
                        >
                            Trade
                        </Button>
                    </>
                )}
            </Row>
        </Panel>
    );
}
