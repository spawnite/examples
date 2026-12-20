# The PvP rules

This page covers where one player's hit on another lands, what it deals, the combat mark and the knockout's PvP side. The code lives in `src/pvp/`, in the `pvp()` plugin, which the game lists beside `teams({ freeForAll: true })`, so no player is another's ally and the rule alone decides.

## Who can be fought

A fight between players follows one rule: a player can be fought while standing where player damage is on or while marked, a hit lands only when both players can be fought, and a landing hit marks both for 30 seconds. Player damage is on in the PvP zone. The code calls a player who can be fought hot.

- **Hot:** a player standing where player damage is on, or a marked player anywhere past the home line. `isInPvpZone` in `src/pvp/zone.ts` answers it for a place, as [the wedge's page](wedge.md#where-player-damage-is-on) says.
- **A hit lands when both are hot.** A marked player who leaves the zone can hit, and be hit by, a player in the zone or another marked player, anywhere past the home line outside a claim's light.
- **Never hot:** an unmarked player where player damage is off, such as one who never entered the zone. Such a player cannot be hurt by a hot player and cannot hurt one.

For example, Ada stands in the zone and shoots Bo, who also stands in the zone. Both are marked for 30 s. Bo runs out of the zone into the Deep, Ada follows and shoots, and the hit lands, since Ada is in the zone or marked and Bo is marked. Both marks start again. Cy, who never entered the zone and was never hit, walks by: neither Ada nor Bo can hurt Cy, and Cy cannot hurt them.

## Where a hit lands

The game's hit rule, `pvpHitRule` in `src/pvp/rule.ts`, answers every path that asks whether a hit lands: a shot's search, aim assist and `dealDamage`. The room decides every hit, and the player's page predicts it with the same rule from the same records: where each player stands, each player's mark and each group's members. The rule refuses a hit between two players for the following reasons, in this order:

- **`same-group`:** the two are members of one group, anywhere. The rule reads the members from each group's `GroupTrait` in `src/group/group.ts`, which every page holds.
- **`in-light`:** either player stands in a claim's light, a burning lantern's circle. A carried lamp and a dark lantern are no light here.
- **`inside-line`:** either player stands inside the home line, marked or not.
- **`outside-pvp`:** either player is not hot: unmarked, where player damage is off.

A refused shot passes through the player, as through an ally, and strikes what stands behind. It shows no hit marker and marks nobody. The shooter reads why at the bottom of the screen for 3 s instead, from `<PvpRefusalLine>` in `src/pvp/PvpRefusalLine.tsx`:

| Refusal       | The line                                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------- |
| `same-group`  | "That player is in your group"                                                                                      |
| `in-light`    | "Nobody is hurt in a claim's light"                                                                                 |
| `inside-line` | "Nobody is hurt inside the home line"                                                                               |
| `outside-pvp` | "That player is outside the PvP zone and unmarked", or "You are outside ..." where the shooter's side is the reason |

The line names no player, so it tells the shooter nothing about a stranger but the reason. It reads an instant shot's path as the room reports it, against the body as it stands now, cut by a crouch or a slide.

A creature's hit, a hit on a creature and a player's own hit are left as they are.

## What a hit deals

A hit between two players deals the gun's PvP damage, whatever its PvE damage, from `pvpDamage`:

| Gun                                  | PvP damage a hit on the body |
| ------------------------------------ | ---------------------------- |
| The start revolver, single action    | 25                           |
| The revolver's double action, tier 1 | 17                           |
| The revolver's blackwood refit       | 25                           |
| The revolver's heartwood refit       | 38                           |
| The blackwood rifle                  | 60                           |

The start revolver downs a player at full health in four body hits, 2.4 s at its 0.8 s cycle, and the double action in six, 2 s at its 0.4 s. The blackwood refit takes four, 1.2 s, and the heartwood refit three, 0.8 s.

Every player's character carries a head, `playerHeadZone`, the weak spot a shot strikes for 1.5x, against a creature's core at 2x. The head's place, 1.6 m up with a 0.15 m radius, is an estimate for the play read.

A crafted round helps less against a player than against a creature: a charcoal round deals 1.1 times the gun's PvP damage and a heart-charcoal round 1.2 times, as [the weapons page](weapons.md#keys-and-rounds) says. One hit between players takes at most 90% of a full-health player, `playerHitCap`, whatever the round, the gun and the zone. So the rifle's head hit with a heart-charcoal round, 108, deals 90, and no hit downs a player at full health.

## The combat mark

A hit between two players that lands marks both the dealer and the player hit, each for 30 s from that hit, `combatMarkSeconds` in `src/pvp/mark.ts`. A new landing hit starts both marks again. Crossing into or out of the zone starts no timer of its own, and a refused hit marks nobody.

A marked player is hot past the home line, and a marked character cannot cross into a claim's light. The hold, a predicted system after the characters' move, stands it back out on the side it came in by, on the player's page and the room alike. The player hit is held as the dealer is, so for 30 s a player who was hit cannot run into a light, though a lantern lit round them still shelters them where they stand.

The hold reads the whole move, so a shove that crosses a light in one tick is caught too. Short of the light's middle the character slides along the rim; past the middle, or clean across, it stops where it entered, its sideways speed spent. A jump or a fall carries on. Where two lights overlap, it stops where their rims cross. A character that stood in the light before the move, such as one round a lantern lit beside it, crossed nothing and stays. A touch that gets a knocked-out player up keeps the mark, and standing again at home clears it.

The player's record in the world keeps the mark through `combatMarkSave`, so leaving before it clears keeps it. A restored mark never runs past 30 s from the restore. While marked, the player sees the mark's clock, "Marked 0:24", small in the top bar's right column, as [the top of the screen](../ui/style.md#the-top-of-the-screen) says. The player's first mark also shows one line, once, as [the lessons](night.md#the-lessons) say. It says what a mark does in general, since a first hit that knocks the player out may clear its mark at the respawn before the line shows:

> A hit between players marks both for 30 s. Past the home line, a marked player can fight and be fought by rivals marked or in the PvP zone, and no lantern's light lets them in.

## The knockout's PvP side

A player another player downs is knocked out, never killed, as [the Deep's knockout](deep.md#the-knockout) lays down any player at no health, and the cargo bag takes the cargo, the only thing at risk. The character carries `KnockedOutByTrait`, the downer's id and name, until it stands again, and the knocked-out panel reads "Knocked out by" and the name.
