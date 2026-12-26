import { Image, Row, Text } from "@spawnite/engine";
import { noPicture, readCount } from "../farm/countLooks";
import { coinName } from "../farm/Pickups";

/** What `TradeCoins` takes. */
export interface TradeCoinsProps {
    coins: number;
    /** Whose coins, read after the count, such as "your offer". */
    label: string;
    /** Its layout in the row. The default centres it in a set width, so
     *  counts at a row's end line up; a count that leads a row passes ""
     *  so its coin stays put as the number grows.
     *  @defaultValue `"min-w-14 justify-center"` */
    className?: string;
}

/** A count of coins with the coin's picture. */
export function TradeCoins({
    coins,
    label,
    className = "min-w-14 justify-center",
}: TradeCoinsProps) {
    return (
        <Row
            gap="xs"
            role="img"
            aria-label={`${coins} coins, ${label}`}
            className={`shrink-0 ${className}`}
        >
            <Image
                src={readCount(coinName).image ?? noPicture}
                label=""
                className="size-6 [image-rendering:pixelated]"
            />
            <Text tabular className="font-bold text-[#ffe08a]">
                {coins}
            </Text>
        </Row>
    );
}
