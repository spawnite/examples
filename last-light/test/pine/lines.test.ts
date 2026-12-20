// @vitest-environment node
import { expect, it } from "vitest";
import {
    BossBarMode,
    readBellRefusalLine,
    readBossBar,
} from "../../src/pine/lines";
import { BellRefusal } from "../../src/pine/rules";

it("words each of the bell's refusals, with the wait left where it ends on a clock", () => {
    expect(readBellRefusalLine(BellRefusal.Resting, 61)).toBe(
        "The Pine's bell rests: it rings again in 1:01",
    );
    expect(readBellRefusalLine(BellRefusal.RingerWaiting, 3600)).toBe(
        "You rang the Pine's bell lately: you may ring it again in 60:00",
    );
    expect(
        readBellRefusalLine(BellRefusal.Resting, 61, { duskSecondsLeft: 186 }),
    ).toBe("The Pine's bell rests for 1:01. Dusk in 3:06");
    expect(
        readBellRefusalLine(BellRefusal.RingerWaiting, 240, {
            duskSecondsLeft: 186,
        }),
    ).toBe("Your wait ends in 4:00. Dusk in 3:06");
    expect(readBellRefusalLine(BellRefusal.Running, 0)).toBe(
        "The Pine's event runs now",
    );
    expect(readBellRefusalLine(BellRefusal.OutsidePlaza, 0)).toBe(
        "Ring the Pine's bell from inside its plaza",
    );
});

it("reads the Warden's bar: its meter through a wind-up and the kneel's gap, and no bar while it kneels or stands", () => {
    expect(readBossBar({ mode: BossBarMode.Strike, share: 0.624 })).toEqual({
        mode: BossBarMode.Strike,
        percent: 62,
        line: "Stop its strike: shoot its head",
    });
    expect(readBossBar({ mode: BossBarMode.Kneel, share: -1 })).toMatchObject({
        percent: 0,
        line: "Shoot it to make it kneel",
    });
    expect(readBossBar({ mode: BossBarMode.Kneeling, share: 0.5 })).toEqual({
        mode: BossBarMode.Kneeling,
        percent: null,
        line: "Kneels through the last wave",
    });
    expect(
        readBossBar({ mode: BossBarMode.Standing, share: 1 }).percent,
    ).toBeNull();
});
