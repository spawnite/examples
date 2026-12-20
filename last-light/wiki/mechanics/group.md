# The group

A group is the players who share one home lantern, its level and everything they build. A player who plants a home founds a group of one and leads it, and so does a player in no group who invites another, before any home stands. Others join by the leader's invitation or by asking at the home. The group's code lives under `src/group/`, and the design page's group section is the design it builds to.

The group is the game's own until the engine's groups plugin, its design, lands. Its record keeps that plugin's shape: one leader, a successor, the members' stamps, the invitations, the requests and the log.

## One home, one level

A group keeps one home lantern, and its level is the group's. The bell hangs on the home alone, so a group calls one siege at a time. A held rising night raises the group, as [the lantern's page](lantern.md#raise-the-groups-level) says, and its home's light widens and its tank grows. The bench, the chest and the pieces read the group's level.

The level lives in the group's record and not on the home. A home whose fuel ran out loses its land, as [the lantern's page](lantern.md#what-the-world-keeps) says, and the group keeps its level, its sparks and its held nights while it has members. Its leader then plants a new home at that level, with a full tank.

A group that never planted, such as friends who formed it by invitation, has its home planted by whichever member plants first. A group whose packed lantern waits has it planted by its leader while the leader is in the world and active, and by any member otherwise, refused `leader-here`. A member of a group whose home stands is refused `home-exists`. `findHomeRefusal(world, playerId)` in `src/lantern/claims.ts` judges both, on the ghost and on the room.

## The record

A group is one entity in the world's record, `groupPrefab` in `src/group/group.ts`, with two traits. `GroupTrait` reaches every page, since every lantern's light reads its group's level:

| Field                 | What it holds                                                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `id`                  | The group's own id, which never changes: its founder's id and the second it was founded.                                       |
| `level`               | 1 to 12. A new group starts at 1.                                                                                              |
| `sparks`              | The sparks it holds, oldest first: a rise from level 4 spends one.                                                             |
| `bellNight`           | The world-clock night the bench or the playtest last rang it on, or -1, as a room loads.                                       |
| `heldNights`          | Nights the group held, risen or not.                                                                                           |
| `heldDifficulties`    | The hardest difficulty held on each night above standard, by the night's level.                                                |
| `riseHeldAtSeconds`   | The Unix second of the last held rise, or -1. From level 4, the next night waits for the nightfall after the later of the two. |
| `replayHeldAtSeconds` | The Unix second of the last held replay, or -1, read with `riseHeldAtSeconds` as one hold a night, and alone below level 4.    |
| `restEndsAtSeconds`   | The Unix second a lost night's rest of the bell ends, or -1.                                                                   |
| `leader`              | The leader's player id; empty for a fixture's group, which nobody leads.                                                       |
| `members`             | Every member's player id in the order they joined, the leader among them.                                                      |
| `memberInvitesJoin`   | Whether every member's invitation brings membership, not the leader alone.                                                     |

`GroupRosterTrait` stays on the room, since its stamps say when a base stands empty:

| Field                 | What it holds                                                                                                                     |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `stamps`              | Each member's name, the second they joined and the second they were last seen.                                                    |
| `successor`           | The member the leader named who accepted, or empty.                                                                               |
| `successorOffer`      | The member the leader named who has not accepted yet, or empty.                                                                   |
| `warnedAtSeconds`     | When the members were warned the lead passes for silence, or -1.                                                                  |
| `invitations`         | The players invited to join, by whom and when.                                                                                    |
| `requests`            | The players who asked at the home, and when.                                                                                      |
| `heldJoins`           | Joins accepted while the group's siege stood, which commit at its settlement.                                                     |
| `formerPlayer`        | For a home of one packed as its player joined another group or left, that player, the one who may return to it.                   |
| `revision`            | Counts each change to the members, the requests and the invitations.                                                              |
| `defenders`           | Every defender of a night the group held, each once, the newest 64.                                                               |
| `cleanExitAtSeconds`  | The latest second a member quit the world, or -1: when a dry home falls due, as [the lantern's page](lantern.md#a-dry-tank) says. |
| `disconnectAtSeconds` | The latest second a member's connection dropped or the room put the member out, or -1.                                            |
| `log`                 | The newest 32 entries: founded, joined, left, removed, a new leader, a home planted, a home packed.                               |

Each lantern names its group, as [the lantern's page](lantern.md#the-light-the-level-and-the-fuel) says. `groupSave` and `groupRosterSave` in `src/group/save.ts` keep both traits, listed on `defineGame`'s `worldSaves` as `groups` and `groupRosters`.

## The group's window

J, or the Group button on a phone, opens the group's window, a narrow panel beside the world. Every player sees the invitations waiting, and, standing in the light of another group's home, a button to ask to join it. A player whose own home of one would pack reads that it packs and waits for them, before a second press accepts an invitation, asks at a home or leaves a group of one.

A member sees the members first, one row each with the leader, acting, successor and friend marks, health or "down", and distance, under a "2 of 8" count and the level and fuel. The requests and the invitations follow, then a player's old home of one where it waits, then the players to invite, then the leader's setting, whether members may invite, as a switch that shows its state. The last three entries of the log come next, and the Leave button stands apart at the foot.

A join that packs the player's home of one shows "Your old home waits" for 8 s, since the notice shares the top of the screen with the day's clock and the bell. The window's Old home row keeps its level, the day it packed, and how the player goes back to it.

The players to invite show to every player, each row with a small Invite button for a player in no group and for whoever may invite for the group. They list the player's friends in the world first, marked, then the players outside the group within the look invite's 4 m, each part by name. Where either player is open to the other's hits, nobody is listed by nearness, as the look's next paragraph says. The rest of the world is found by a search box, by any part of the name. Eight rows show at most. A player outside the group shows no distance and the list never orders by it, since either would be a radar on strangers. The friends come from the page's own read of the platform, `useWorldDirectory`, and the room learns nothing of them. `listInvitable` in `src/group/invitable.ts` picks the rows.

## Inviting by a look

Looking at another player whose character stands within 4 m of the player's own shows "Invite <name> to your group" with I, and I sends the invitation. `findLookedPlayer` in `src/group/lookInvite.ts` picks the character nearest the camera's facing on the ground, within 20 degrees, and counts height in the reach. It reads the camera's turn, not its tilt. It reads no line of sight, so a wall within 4 m does not hide a player. So where either player is open to the other's hits, in the PvP zone or with a combat mark past the line, nobody is offered by a look, since a name would tell of a player behind cover. A player there invites by name from the window. `isOfferedByNearness` in the same file decides it. While a free look holds, on Alt, nobody is looked at, since the camera's framing then gives the look's anchor rather than the view.

An invitation waiting for the player shows as a card at the top right while the window is shut, with a sound as it arrives. It names the leader, and the member who sent it where another did, with Accept on I and Decline on P, each a button a tap or a click answers too, and a bar that runs down to its lapse. A second invitation waits behind the first, and the card counts it. The open map covers the HUD, so the same card shows at the map's top right. While the card shows, I answers it whoever the player looks at, and while the window is open, its own buttons answer instead. An acceptance that leaves a group of others, or packs the player's own home of one, opens the window instead, which says so before a second press. `readInvitationCard` and `readInviteKeyAction` in `src/group/GroupCue.tsx` are its reads.

An invitation lapses after 60 seconds, an estimate: the invitee is in the world to answer it, and the inviter asks again with a look. A request at a home lapses after 7 days, since the leader may be away.

`GroupCue` in the same file keeps one line over the group's vitals while the window is shut, in this order:

- The player looked at, with I, unless an invitation's card shows. A look is brief and a request waits for days, so the look comes first.
- A request at the home, for whoever answers it, with J.
- The player's own invitation waiting for an answer, as "Waiting for <name>, 42 s", then for 5 seconds of the world's clock "Invited <name>", "<name> joined your group", "<name> joins when the night settles" for a join the group's night holds, or "<name> did not join".

Otherwise no line stands, so a player alone among others plays with a clear HUD. The look's line teaches the invite, and the loading tip names the group's key.

An answer's line stands over the cue for its 5 seconds, and I invites nobody meanwhile, so a press never invites a player the line does not name.

Until the group first plants a lantern, the tracker's first card carries a quiet line under its plate, "Press J to invite friends before anyone plants", with its key drawn inside the words. A packed home counts as planted. It is no step: it has no check mark, never leads and never blocks the plant.

The window reads `GroupViewTrait`, which the room writes on each player's own entity a few times a second, where it changed. It carries the player's own group's lists and the invitations waiting for the player, so no stranger reads another group's stamps. `readLocalGroupView(world)` in `src/group/view.ts` reads it on a page.

## Where the members stand

The map shows every member of the reader's group wherever they stand in the valley, at their place and facing, and the compass can read the same record. A page holds another player's character only within the room's interest radius, 60 m, so the map cannot read a far member's character. The room keeps one record per group instead, `GroupPositionsTrait` in `src/group/positions.ts`.

`showGroupPositions` writes it four times a second of the room's clock, where it changed. It holds each connected member's player id, place to the metre and yaw to a hundredth of a radian, in the group's order, as parallel lists, so a send carries a short list of numbers. A member who disconnects drops out and comes back on a rejoin, and a member knocked out shows where they lie.

The record lives on an audience entity of the group's connected members, which the engine's `spawnAudience` makes. Such an entity is visible to its members alone, and it has no pose, so interest holds it on their pages at any distance. A stranger's page never receives it. `findGroupPositions(world, groupId)` finds it, and the map's `readMapPicture` in `src/map/mapPicture.ts` reads it.

## The commands

Each command is on the `groups` plugin, `src/group/groups.plugin.ts`, and the room answers it:

| Command            | Fields                         | What it does                                                                                                       |
| ------------------ | ------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `invite`           | `player`, a player in the room | Invites the player for 60 s, founding a group with no home for a sender in none.                                   |
| `revoke`           | `at`, `revision`               | Revokes the invitation at that place in the list.                                                                  |
| `accept`           | `group`                        | Accepts the group's invitation and answers `isHeld`: true while the group's night holds the join until it settles. |
| `decline`          | `group`                        | Declines it.                                                                                                       |
| `request`          | none                           | Asks to join the group whose home's light the sender stands in.                                                    |
| `answer`           | `at`, `revision`, `isYes`      | The leader lets the asker in, or turns them away.                                                                  |
| `leave`            | none                           | Leaves the sender's group.                                                                                         |
| `remove`           | `at`, `revision`               | The leader removes the member at that place.                                                                       |
| `successor`        | `at`, `revision`               | The leader names that member successor; the leader's own place clears it.                                          |
| `acceptSuccession` | none                           | The named member accepts.                                                                                          |
| `settings`         | `memberInvitesJoin`            | The leader's setting: whether every member's invitation brings membership.                                         |

A command that names a place in a list sends the roster's `revision` the window read, and is refused `roster-changed` where the list changed under it. The refusals are `GroupRefusal` in `src/group/membership.ts`:

| Refusal             | When                                                                      |
| ------------------- | ------------------------------------------------------------------------- |
| `not-in-group`      | The player belongs to no group, or not to that one.                       |
| `not-leader`        | It is the leader's call, or the acting leader's while the leader is away. |
| `already-member`    | The player is a member already.                                           |
| `group-full`        | The group holds 8 members, offline members counted.                       |
| `siege-in-progress` | The group's siege stands, from its call to its settlement.                |
| `no-invitation`     | No invitation from that group waits for the player.                       |
| `no-home`           | The player stands in the light of no other group's home.                  |
| `roster-changed`    | The list the command named a place in changed.                            |
| `not-a-player`      | The entity named is no player.                                            |
| `no-offer`          | Nobody named the player successor.                                        |
| `too-many-waiting`  | 8 invitations, or 8 requests, already wait.                               |
| `leader`            | The leader is never removed.                                              |
| `downed`            | The player lies knocked out, and the change would pack their home of one. |

## Joining and leaving

A join is one write: `joinGroup` in `src/group/membership.ts` checks the cap, both groups' sieges and the player's group, then leaves the old group and joins the new one. A join that fails leaves the old membership whole. While the joining group's siege stands, an accepted join waits in `heldJoins` and commits once the siege settles, and the window says so. A held join keeps its seat against the cap. A player who joins another group meanwhile drops it, and every request of theirs, so a later choice is never overridden.

A player who leads a group of one and joins another, or leaves it, packs its home at once, lit or dark, as [the lantern's page](lantern.md#the-pack) says. The land is free at once, nothing stands, and nothing is lost. The old group is kept while it holds its packed lantern, with no time limit, and `formerPlayer` names the one player who may return to it. A join or a leave that would pack a home of one is refused `downed` while its player lies knocked out.

A player who leaves the new group, or is removed from it, is back in the old group, at its level, and plants its packed lantern like any other. A player in no group who plants goes back to the old group first. A player in the new group can neither plant the old lantern nor open its stacks. One right, never two: a second old group folds into the higher level's, the newer on a tie. Its stacks and its unspent sparks move, so only the lower level and its history go. `forgetErasedPlayer` ends an old group once its player's account is erased; the engine tells a world of no erased account yet, so nothing calls it in a room.

A leave or a removal ends access at once, and every lantern and piece stays the group's. A character inside the group's land stands at the Pine, so nobody is shut inside a door they can no longer open; anywhere else it stays, cargo and all. A leaving leader's lead passes to the accepted successor, else the longest-standing active member, else the longest-standing member.

A member comes back from a knockout at the group's home while it burns, and at the Pine while its tank is empty or the group keeps no home at all. A lost night leaves the home lit. A player in no group comes back at the spawn, as a newcomer starts. `readHomeRespawn` in `src/deep/knockout.ts` says where. While the player lies knocked out, the room points the respawn again every step, before the respawn takes it, and at every change of group. So a home that runs dry during the wait sends the player to the Pine, and a leave never stands the player behind the old group's doors.

## The leader

One leader decides who joins and who is removed, names the successor, and lets members' invitations bring membership. Every member builds, feeds every lantern and rings the bell.

The room's sweep, `keepGroups`, runs once a second of its clock. It stamps each seated member at most once in 10 minutes, lapses invitations older than 60 seconds and requests older than 7 days, and commits the joins a settled siege held. It also passes the lead and ends a group with no members, no lanterns and no player to return to it. The rules over the stamps are pure reads in `src/group/roster.ts`:

- **Active** means in the world within the last 14 days, `inactiveSeconds`.
- **Counted** toward the home's pieces share means 3 days in the group and active, `readCountedMembers`. No pieces share reads it yet.
- **A leader away** 3 days, `awaySeconds`, hands the acting lead to the successor's pick, `findActingLeader`, until the leader is back.
- **The warning** marks `warnedAtSeconds` on day 11, and the window shows it.
- **The lead passes** on day 14, `findLeadPass`, to the accepted successor if active, else the longest-standing active member. With nobody active, the members stay members and the first one back leads.

A pass that falls due during the group's siege waits for its settlement. Every number is a chosen estimate.

## Voice

Players talk by voice on the platform's two talk keys, `src/group/voice.ts`, which the game's `defineRoom` names:

- **V, nearby:** everyone close by, group or not, from the speaker's side. The voice plays in full within 5 m and fades to silence at 35 m. Past 35 m the room forwards nothing.
- **B, the party:** the speaker's own group at any distance, flat and in full. A player in no group reaches nobody on B. When a player leaves the group, the room closes their party routes in that step, and the media server pauses the streams as [the voice page](https://wiki.spawnite.com/engine/audio/voice/#when-a-change-reaches-the-players) says.

One key sends at a time, by the platform's rule: B held beats V held, and V needs a fresh press after B is let go.

The party channel reads the group from `GroupTrait` with `groupBy`, not the engine's `parties()` or a team channel, since the game runs `teams({ freeForAll: true })`. Each key is the player's own and follows them from game to game, so the game binds neither, and the player's mute and the app's mute win over both. The game adds no rule of its own about who may talk:

- A knocked-out player talks and hears on both channels from where they lie, so they can call for a friend to get them up.
- A player with no character, such as a spectator, which the game has none of, is heard on B and not nearby.
- A player waiting for a seat in a full world is in no room, so has no voice.

The engine and the player app draw all of voice: the microphone button with "V Nearby" and "B Party", the play screen's names of whoever talks on B, the settings' voice rows and the app's voice panel. The game draws no voice mark of its own. The play screen never names a nearby speaker, and the panel marks one by name only while the player hears them, with no distance or direction. A development room has no media server, so a page there shows the microphone button disabled, reading "No voice in dev". Voice works in the player app and on a hosted room.

## Not built yet

- An invitation by link or code, which lands a friend who is not in the room: the engine's groups plugin, as its design's admission says.
- Moving the home, the pieces share per home, alliances and the salvage itself.
