The town scene is the one place players share: a small market town where each player sees the others walk, with their names over their heads, and talks to them in the text chat. The farm, the village, the harbour and the mine stay each player's own, played alone on the page as before. Only the town runs in a room. The scene is `src/scenes/Town.tsx`, on the map `src/maps/town.json`. The room and each page mount it through `src/scenes/FarmOrTown.tsx`, the one root they share, so each prop a page draws binds to the one the room runs. The places the scene's code stands its pieces at are one table in `src/maps/townPlaces.ts`.

## Reached from

The town's card on any outdoor map's signpost, or Visit the town under Play in the game's menu, takes the player into a town room, a friend's first where one is open, as Play picks one. Where none takes the player, the refusal sound plays and the player stays on the map. A dirt road runs north into the town from its south edge, and the character arrives a few steps up it, facing the square. A walk back down the road to its foot, or Go home under Play in the town's menu, sends the player home, and the page opens the farm on the map the player left from, played alone as before.

## What is in it

- The cobbled square, 20 by 14 cells, with the well in its middle and two benches either side of it, facing each other across it: the spot where two players stand face to face.
- The town hall on the square's north side, two houses at each of its north corners, and a house on its east and west sides, each with its lamp and window boxes.
- Two market stalls on the square's south edge, one either side of the road in, with crates beside them, and a notice board by the town hall.
- The dirt road south from the square to the map's edge, a signpost at its foot, flower beds, kitchen gardens and hay along it, and meadows and woods round the town's rim.

## What the town keeps

The town keeps no land, and its room writes nothing into the player's farm save: nobody farms, builds, sleeps or works there. Only a fetch writes the farm's save while the player stands in town, from the player's own page. Each player shows the others only the outfit the player owns, the account's name over the character's head and the chat. The town has no menu that pauses the world, no bed, and no card for the time away, since the town's clock runs for every player at once. A room holds at most 30 players.

Each signed-in player carries a town bag in the town: goods and coins in a keyed save under the player's account, which only the town's rooms hold. The town opens it as the player arrives and closes it as the player leaves, and the player's coins in it show at the top left. A guest, who has not signed in, gets no town bag and does not trade. `src/town/townBag.ts` holds the bag's record and its rules, and `src/town/town.plugin.ts` opens and closes it. A press on the bag's coins opens its menu while the bag is open. "Send to the farm" packs goods and coins home. "Fetch from the farm" opens the farm's bag, wallet and trip note beside the town's seat and sends the pick to the bag in one commit, as the farm's door does, with no walk home. `src/town/farmFetch.ts` holds the fetch and `src/town/FetchPicker.tsx` its picker. In a development room, the devtools' "Stock the town bag" step fills the bag.

A visit is time away from the farm. Back home after more than a minute in the town, the farm runs on by the visit's length, as it does after the game stood closed. The crops grow, the jobs work and the hour moves, and the welcome-back card names the time away.

## Trading

A tap on another player's character shows a Trade button over that character's head, while both players' town bags are open, and a press asks that player, who answers Trade or No thanks. Both then see one window with each side's offer, drawn from their town bags. Each side marks the offer ready, and the player of a ready side cannot edit its offer until that player takes ready back. A change by the side not ready clears both readies, and a Ready the room takes after a change it had not shown is refused, so no player accepts terms they never saw. When a send home leaves the bag short of its player's offer, ready or not, the offer comes down to what the bag still holds and both readies clear. The swap happens whole once both are ready: it writes both bags in one step, and the room's next save keeps both or neither.

The player adds coins to an offer with chips of fixed amounts, and All adds every coin left. A chip shows while the bag, offered coins included, holds its amount, and dims once the coins left are fewer. A bag of one to four coins shows +1 alone beside All. The sheets that pack for town, send to the farm and fetch from it use the same chips. `src/town/OfferCoins.tsx` draws them.

The room refuses a swap with a reason when a bag has no room or an offered good or coin is gone, and ends the trade when a trader leaves. It refuses a trade with a guest on either side. Other players' pages read only whether a player can trade, never whether the player signed in, and an ask of a player who cannot trade reads the same whatever the reason. `src/town/trade.plugin.ts` holds the rules, `src/town/TradeButton.tsx` the tap and the button, `src/town/TradeAsk.tsx` the ask and its answer, `src/town/TownTrade.tsx` the window's wiring and `src/town/TradeWindow.tsx` the window.
