import { Text } from "@spawnite/engine";
import type { RankBarWords } from "../../lobby/rankDisplay";

//  A rank bar's words, the same on the results card and the Rank page: the
//  number is the bar's own fill, so it never reads as the share left, and
//  the next step sits where the bar ends. Each page sizes them.

/** The fill at the bar's start: "20%" with "of Gold III" small beside it. */
export function RankFillWords({ words }: { words: RankBarWords }) {
    return (
        <Text as="div" className="ss-bar-fill-words">
            <Text className="ss-bar-fill">{words.fill}</Text>
            <Text className="ss-bar-of">{words.of}</Text>
        </Text>
    );
}

/** The next step, named under the bar's end: "Next: Gold III". */
export function RankNextWords({ words }: { words: RankBarWords }) {
    return (
        <Text as="div" className="ss-bar-next">
            {`Next: ${words.next}`}
        </Text>
    );
}

/** The bar's words as one sentence, for a reader that cannot see it. */
export function describeRankBar(words: RankBarWords): string {
    return `${words.fill} ${words.of}, next ${words.next}`;
}
