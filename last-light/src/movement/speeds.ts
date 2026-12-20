/** The keeper's jog on plain keys, his sprint on Shift and his walk with
 *  the gun aimed, in metres a second. His side steps and backpedal are
 *  shares of the jog or the aimed walk (`game.ts`), his crouch a share of
 *  the jog, and the sprint's multiplier and the aim's slow are ratios of
 *  these. Arc Raiders measures 3.65 and 6.32, and shipped
 *  shooters jog at 3.0 to 4.8 and sprint at 5.0 to 7.8. */
export const keeperSpeeds = {
    jog: 3.75,
    sprint: 6.25,
    aimedWalk: 1.75,
} as const;
