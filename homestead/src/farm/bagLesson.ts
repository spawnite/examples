/** The bag's lesson on the glade: the seconds of game time after the
 *  second oak's wood lands before it shows, the seconds after it shows in
 *  which a press leaves it up, its line, and the call under it for the
 *  input in hand. The press guard lets a chop's click already on its way
 *  pass, so a player still swinging reads the line. A pad's call
 *  follows its interact button's glyph, since the bag takes no pad
 *  button, so the pad only closes it. */
export const bagLesson = {
    delaySeconds: 1.5,
    pressGuardSeconds: 0.8,
    line: "Your wood is in the bag",
    calls: { pointer: "Click to open", touch: "Tap to open", pad: "Open" },
} as const;
