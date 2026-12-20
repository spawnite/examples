import { useEffect, useState } from "react";
import {
    Button,
    ButtonVariant,
    CommandStatus,
    Modal,
    readTrait,
    sendCommand,
    Text,
    usePlayer,
    useWorld,
    useWorldRead,
    type World,
} from "@spawnite/engine";
import {
    BoatOffer,
    BoatOfferRefusal,
    boatOrders,
    BoatState,
    BoatTrait,
    boatRows,
    calculateBonus,
    calculateOffer,
    findBoat,
    isOffered,
    isOpeningBoat,
    offerBonus,
    offerTerms,
    trustForRush,
    readSupply,
} from "../dock/boat";
import { CloseButton } from "./CloseButton";
import { Coin } from "./Coin";
import { useIsVisitor } from "./crew";
import { Sheet, useHud } from "./hudStore";
import { IslandPicture } from "./IslandPicture";
import { islandModal } from "./islandModal";
import { offerNames } from "./islandLog";
import { readRefusalLine } from "./usePurchase";
import { formatClock } from "./BoatOrderCard";

//  The offers for the next boat, Township's helicopter orders at the
//  dock: a card for each offer with each juice and its count, how long
//  the boat waits, its bonus and what else it gives. A member chooses
//  one, which repeats until someone changes it; a visitor reads them.

/** What a refused choice says on the sheet's last line. */
const refusalLines: Record<BoatOfferRefusal, string> = {
    [BoatOfferRefusal.Visitor]: "Members choose the boats",
    [BoatOfferRefusal.Unoffered]: "Rosa does not offer it yet",
    [BoatOfferRefusal.BoatIn]: "The boat is in: choose once it sails",
};

/** What each offer gives beside its bonus. */
const offerGifts: Record<BoatOffer, string> = {
    [BoatOffer.Trader]: "Small and steady",
    [BoatOffer.Contract]: "A mark of Rosa's trust",
    [BoatOffer.Rush]: "Quick and rich",
};

/** A juice an offer asks for, as its card shows it. */
interface OfferLine {
    picture: string;
    label: string;
    asked: number;
}

/** An offer as its card shows it. */
interface OfferView {
    offer: BoatOffer;
    lines: OfferLine[];
    waitSeconds: number;
    bonus: number;
    isOffered: boolean;
    isChosen: boolean;
}

/** The offers for the next boat while the crew may choose, and Rosa's
 *  trust, or null while a boat is in or the opening's boats are fixed. */
export function readBoatOffers(world: World) {
    const entity = findBoat(world);
    const boat = entity && readTrait(entity, BoatTrait);
    if (!boat || boat.state !== BoatState.Away || isOpeningBoat(boat.sailed))
        return null;
    const views: OfferView[] = Object.values(BoatOffer).map((offer) => {
        const asks =
            boat.offers[offer] ??
            calculateOffer(offer, boat.sailed, readSupply(world));
        return {
            offer,
            lines: boatRows.flatMap(({ picture, label }, row) =>
                asks[row] ? [{ picture, label, asked: asks[row] }] : [],
            ),
            waitSeconds: offerTerms[offer].waitSeconds,
            bonus: calculateBonus(asks, offerBonus),
            isOffered: isOffered(boat, offer),
            isChosen: boat.chosen === offer,
        };
    });
    return { views, trust: boat.trust };
}

export function BoatOffers() {
    const world = useWorld();
    const { sheet, close } = useHud();
    const isVisitor = useIsVisitor(usePlayer());
    const offers = useWorldRead(readBoatOffers);
    const [line, setLine] = useState<string | null>(null);
    const isOpen = sheet === Sheet.Offers;
    const isChoosing = offers !== null;
    //  The boat sailing in ends the choice: the offers post again as it
    //  casts off.
    useEffect(() => {
        if (isOpen && !isChoosing) close();
    }, [isOpen, isChoosing, close]);

    function choose(offer: BoatOffer) {
        setLine(null);
        void sendCommand(world, boatOrders.commands.chooseBoatOffer, {
            offer,
        }).then((result) => {
            if (result.status === CommandStatus.Refused)
                setLine(readRefusalLine(refusalLines, result.reason));
        });
    }

    function renderButton({ offer, isOffered, isChosen }: OfferView) {
        const className =
            "island-button island-outlined mt-auto w-full whitespace-nowrap text-center";
        if (!isOffered)
            return (
                <Text
                    as="span"
                    className={`${className} island-wood text-[0.75em] whitespace-normal`}
                >
                    {`Fill ${trustForRush} of Rosa's contracts: ${offers?.trust ?? 0} of ${trustForRush}`}
                </Text>
            );
        if (isChosen)
            return (
                <Text
                    as="span"
                    className={`${className} island-button-cream island-ink text-[1.05em]`}
                >
                    Chosen
                </Text>
            );
        if (isVisitor)
            return (
                <Text
                    as="span"
                    className={`${className} island-button-cream text-[0.85em]`}
                >
                    Members choose
                </Text>
            );
        return (
            <Button
                variant={ButtonVariant.Plain}
                label={`Choose ${offerNames[offer]}`}
                onPress={() => choose(offer)}
                className={`${className} island-button-go text-[1.05em]`}
            >
                Choose
            </Button>
        );
    }

    function renderCard(view: OfferView) {
        const { offer, lines, waitSeconds, bonus, isOffered } = view;
        return (
            <Text
                key={offer}
                as="div"
                className={`island-parchment flex w-[min(10.5em,28vw)] flex-col items-center gap-1 px-1.5 pt-1.5 pb-2 ${isOffered ? "" : "opacity-70"}`}
            >
                <Text
                    as="span"
                    className="island-ink text-center text-[min(1em,3.6vw)]"
                >
                    {offerNames[offer]}
                </Text>
                <Text
                    as="div"
                    className="flex flex-wrap justify-center gap-x-2 gap-y-1"
                >
                    {lines.map(({ picture, label, asked }) => (
                        <Text
                            as="span"
                            key={picture}
                            className="flex items-center gap-0.5"
                        >
                            <IslandPicture
                                picture={picture}
                                label={label}
                                className={`size-[1.8em] ${isOffered ? "" : "grayscale"}`}
                            />
                            <Text as="span" tabular className="island-ink">
                                {`×${asked}`}
                            </Text>
                        </Text>
                    ))}
                </Text>
                <Text
                    as="span"
                    tabular
                    className="island-ink-sun whitespace-nowrap text-[0.85em]"
                >
                    {`Waits ${formatClock(waitSeconds)}`}
                </Text>
                <Text as="span" className="flex items-center gap-1">
                    <Text
                        as="span"
                        tabular
                        className="island-ink text-[1.05em]"
                    >
                        {`+${bonus}`}
                    </Text>
                    <Coin className="size-[1.2em]" />
                </Text>
                <Text
                    as="span"
                    className="island-ink-go text-center text-[0.8em]"
                >
                    {offerGifts[offer]}
                </Text>
                {renderButton(view)}
            </Text>
        );
    }

    return (
        <Modal
            {...islandModal}
            open={isOpen && isChoosing}
            title="Next boat"
            onClose={close}
        >
            <CloseButton onPress={close} />
            <Text as="div" className="flex w-[min(36em,90vw)] flex-col gap-2">
                <Text
                    as="div"
                    className="flex max-h-[60vh] flex-wrap justify-center gap-1.5 overflow-y-auto p-1"
                >
                    {offers?.views.map(renderCard)}
                </Text>
                <Text className="island-ink text-center text-[0.8em]">
                    The choice repeats for every boat until someone changes it
                </Text>
                {line && (
                    <Text className="island-ink-sun text-center">{line}</Text>
                )}
            </Text>
        </Modal>
    );
}
