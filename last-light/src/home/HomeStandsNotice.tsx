import { useState } from "react";
import { AudioBusName, Hud, playSound, useEvent } from "@spawnite/engine";
import { Notice, useOnceNews } from "../hud/Notice";
import { NewsRank } from "../hud/topSlots";
import { HomeStandsEvent } from "./dawn";

//  The dawn line: when the room tells this page that its home stands whole
//  again after its night, one short sound and one line in the top's news
//  row, once. The room's event comes once, so a page that joins later
//  shows nothing.

/** The line a member reads when the home's last piece is back. */
export const homeStandsLine = "Your home stands again";

/** Seconds the line shows in the news row. */
export const homeStandsSeconds = 4;

/** The sound under the line: the result plate's glass tink, a little lower,
 *  so it reads as the home and not as a level's gift. */
export const homeStandsSound = {
    url: "/assets/sounds/result-unlock.mp3",
    pitch: 0.85,
    volume: 0.8,
} as const;

/** Counts the room's tellings, so each is its own news. */
let tellings = 0;

/** The dawn line and its sound, inside the HUD. */
export function HomeStandsNotice() {
    const [told, setTold] = useState<number | null>(null);
    useEvent(HomeStandsEvent, () => {
        const { url, ...options } = homeStandsSound;
        playSound(url, { bus: AudioBusName.Interface, ...options });
        setTold(++tellings);
    });
    const news = useOnceNews(told);
    if (news.due === null) return null;
    return (
        <Hud>
            <Notice
                key={news.due}
                title="Home"
                rank={NewsRank.Notice}
                showSeconds={homeStandsSeconds}
                onShown={news.onShown}
            >
                {homeStandsLine}
            </Notice>
        </Hud>
    );
}
