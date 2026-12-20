import { useState } from "react";
import {
    Bar,
    Button,
    ButtonVariant,
    CommandStatus,
    Modal,
    sendCommand,
    Text,
    usePlayer,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import { readContributionsView, readPavilionView } from "../views/viewReads";
import {
    barMarkup,
    isPavilionOpen,
    PavilionRefusal,
    pavilionProject,
    pavilionStages,
    type Pavilion,
    type StageAsk,
    type StageRow,
} from "../juice/pavilion";
import { CloseButton } from "./CloseButton";
import { Coin } from "./Coin";
import { ConfirmPurchase, type PendingPurchase } from "./ConfirmPurchase";
import { useIsTreasuryOpen } from "./crew";
import { Sheet, useHud } from "./hudStore";
import { IslandPicture } from "./IslandPicture";
import { islandModal } from "./islandModal";
import { notEnoughCoins, readRefusalLine } from "./usePurchase";
import { isLargePurchase, ShopItemKind } from "./shopCatalog";
import { readCoins } from "../juice/treasury";

//  The beach pavilion's sheet, Coral Island's offering altar at the bar
//  of the recipe board: the four stages in a row with the built ones
//  ticked, the next stage's card with each line's count or its price,
//  and the crew by the bottles each gave. A member pays a coin stage; a
//  visitor reads the sheet and delivers bottles at the crate.

const refusalLines: Record<PavilionRefusal, string> = {
    [PavilionRefusal.Visitor]: "Members pay for the pavilion",
    [PavilionRefusal.Unopened]: "The pavilion opens after the second boat",
    [PavilionRefusal.StageChanged]: "A crewmate built it first",
    [PavilionRefusal.AsksBottles]: "This stage takes bottles at the crate",
    [PavilionRefusal.TooPoor]: notEnoughCoins,
};

/** A bottle line as the card counts it: "Lime and orange 7 / 24". */
function nameLine(ask: StageAsk, line: number) {
    if (!ask.bottles) return "";
    const names = ask.bottles[line].juices.map(({ name }) =>
        name.replace("-juice", ""),
    );
    return names.join(" or ");
}

interface StageCardProps {
    stage: StageRow;
    pavilion: Pavilion;
    coins: number;
    isTreasuryOpen: boolean;
    onPay: () => void;
}

/** The next stage: its picture and name, then each line's count toward
 *  its ask, or its price with Pay. */
function StageCard({
    stage,
    pavilion,
    coins,
    isTreasuryOpen,
    onPay,
}: StageCardProps) {
    const { ask } = stage;
    return (
        <Text
            as="div"
            className="island-parchment flex w-[min(20em,80vw)] flex-col items-center gap-1 px-3 pt-2 pb-3"
        >
            <Text as="span" className="island-ink text-[1.2em]">
                {stage.name}
            </Text>
            <IslandPicture
                picture={stage.picture}
                label={stage.name}
                className="size-[min(6em,16vh)]"
            />
            {ask.bottles ? (
                <>
                    {ask.bottles.map(({ count }, line) => {
                        const given = pavilion.delivered[line] ?? 0;
                        return (
                            <Text
                                key={line}
                                as="div"
                                className="flex w-full flex-col gap-0.5"
                            >
                                <Text
                                    as="span"
                                    className="island-ink flex justify-between text-[0.95em] capitalize"
                                >
                                    <Text as="span">{nameLine(ask, line)}</Text>
                                    <Text as="span" tabular>
                                        {given} / {count}
                                    </Text>
                                </Text>
                                <Bar
                                    label={nameLine(ask, line)}
                                    value={given}
                                    maximum={count}
                                    color="#7cc142"
                                    className="island-wood h-[0.6em] w-full overflow-hidden rounded-full"
                                />
                            </Text>
                        );
                    })}
                    <Text as="span" className="island-ink-sun text-[0.85em]">
                        Walk bottles into the pavilion&apos;s crate
                    </Text>
                </>
            ) : (
                <>
                    {isTreasuryOpen ? (
                        //  The coin and the price alone on the button, as on
                        //  a shop card.
                        <Button
                            variant={ButtonVariant.Plain}
                            disabled={coins < ask.coins}
                            onPress={onPay}
                            label={coins < ask.coins ? notEnoughCoins : "Pay"}
                            className="island-button island-button-go island-outlined w-full text-[1.1em]"
                        >
                            <Text
                                as="span"
                                className="flex items-center justify-center gap-1"
                            >
                                <Coin className="size-[1.2em]" />
                                <Text as="span" tabular>
                                    {ask.coins.toLocaleString("en")}
                                </Text>
                            </Text>
                        </Button>
                    ) : (
                        <>
                            <Text as="span" className="flex items-center gap-1">
                                <Coin className="size-[1.4em]" />
                                <Text
                                    as="span"
                                    tabular
                                    className="island-ink text-[1.3em]"
                                >
                                    {ask.coins.toLocaleString("en")}
                                </Text>
                            </Text>
                            <Text
                                as="span"
                                className="island-button island-button-cream island-outlined w-full text-center text-[0.9em]"
                            >
                                Members pay
                            </Text>
                        </>
                    )}
                </>
            )}
        </Text>
    );
}

export function PavilionSheet() {
    const world = useWorld();
    const { sheet, close } = useHud();
    const isTreasuryOpen = useIsTreasuryOpen(usePlayer());
    const coins = useWorldRead(readCoins) ?? 0;
    const pavilion = useWorldRead(readPavilionView);
    const isOpen = useWorldRead(isPavilionOpen);
    const crew = useWorldRead(readContributionsView)
        .filter(({ given }) => given > 0)
        .sort((a, b) => b.given - a.given);
    const [pending, setPending] = useState<PendingPurchase | null>(null);
    //  The stages built when the confirm opened: the room pays that stage
    //  or refuses, never a later one a crewmate reached meanwhile.
    const [pendingBuilt, setPendingBuilt] = useState(0);
    const [line, setLine] = useState<string | null>(null);
    if (!pavilion) return null;
    const next = pavilionStages[pavilion.built];

    function pay(built: number) {
        setPending(null);
        void sendCommand(world, pavilionProject.commands.payPavilionStage, {
            built,
        }).then((result) => {
            if (result.status === CommandStatus.Refused)
                setLine(readRefusalLine(refusalLines, result.reason));
        });
    }

    function askPay() {
        setLine(null);
        if (!pavilion || !next || next.ask.coins === undefined) return;
        const price = next.ask.coins;
        if (isLargePurchase(price, coins)) {
            setPendingBuilt(pavilion.built);
            setPending({
                item: {
                    name: next.name,
                    picture: next.picture,
                    kind: ShopItemKind.Pavilion,
                },
                price,
                action: "Pay",
            });
        } else pay(pavilion.built);
    }

    return (
        <>
            <Modal
                {...islandModal}
                open={sheet === Sheet.Pavilion && pending === null}
                title="Beach pavilion"
                onClose={close}
            >
                <CloseButton onPress={close} />
                <Text
                    as="div"
                    className="flex w-[min(36em,90vw)] flex-col items-center gap-2"
                >
                    <Text as="div" className="flex justify-center gap-1.5">
                        {pavilionStages.map((stage, index) => (
                            <Text
                                key={stage.name}
                                as="span"
                                className={`island-parchment relative p-1 ${index === pavilion.built ? "ring-2 ring-[#f2c14e]" : ""}`}
                            >
                                <IslandPicture
                                    picture={stage.picture}
                                    label={stage.name}
                                    className={`size-[2.8em] ${index > pavilion.built ? "opacity-50 grayscale" : ""}`}
                                />
                                {index < pavilion.built && (
                                    <Text
                                        as="span"
                                        className="island-ink-go island-outlined absolute right-0 bottom-0 text-[1.1em]"
                                    >
                                        ✓
                                    </Text>
                                )}
                            </Text>
                        ))}
                    </Text>
                    {!isOpen ? (
                        <Text className="island-ink-sun text-center">
                            The crew can restore the pavilion once the second
                            boat sails.
                        </Text>
                    ) : next ? (
                        <StageCard
                            stage={next}
                            pavilion={pavilion}
                            coins={coins}
                            isTreasuryOpen={isTreasuryOpen}
                            onPay={askPay}
                        />
                    ) : (
                        <Text className="island-ink-go text-center">
                            The juice bar is open: it buys every bottle at{" "}
                            {barMarkup} coins over the counter.
                        </Text>
                    )}
                    {crew.length > 0 && (
                        <Text
                            as="div"
                            className="island-parchment flex w-[min(20em,80vw)] flex-col px-3 py-1.5"
                        >
                            <Text
                                as="span"
                                className="island-ink text-[0.95em]"
                            >
                                Bottles given
                            </Text>
                            {crew.map(({ playerId, name, given }) => (
                                <Text
                                    key={playerId}
                                    as="span"
                                    className="island-ink flex justify-between text-[0.9em]"
                                >
                                    <Text as="span">{name}</Text>
                                    <Text as="span" tabular>
                                        {given}
                                    </Text>
                                </Text>
                            ))}
                        </Text>
                    )}
                    {line && (
                        <Text className="island-ink-sun text-center">
                            {line}
                        </Text>
                    )}
                </Text>
            </Modal>
            <ConfirmPurchase
                pending={pending}
                coins={coins}
                onBuy={() => pay(pendingBuilt)}
                onCancel={() => setPending(null)}
            />
        </>
    );
}
