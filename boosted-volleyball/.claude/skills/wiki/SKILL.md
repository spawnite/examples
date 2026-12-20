---
name: wiki
description: Answer a question about the game platform, its engine or its ui from the platform's wiki. Use it when you need to know how a component, a behaviour, the camera, the player or a template works before you build with it.
argument-hint: <question>
context: fork
model: sonnet
background: false
---

Answer this question from the platform's wiki: $ARGUMENTS

Each tool named here belongs to the Spawnite MCP; without it, the game's `spawnite wiki list`, `wiki search <words> --scope <scope>` and `wiki read <page> --part <n>` commands do the same, run through the game's package manager as its `AGENTS.md` spells it.

Each search, by `search_wiki` or `wiki search`, sends a record to the wiki: the query, the scope, the matches' addresses and a random install id. The query has emails, URLs, absolute paths and key-like text replaced first, which cannot catch every private detail, so keep names, secrets and the creator's private details out of it. `list_wiki` and `read_wiki` send no query: their records name the tool and never its arguments. The command line page's section `platform/cli/what-it-sends` lists what else is sent and how to turn the records off, such as `spawnite telemetry disable`.

1. Call the Spawnite server's `list_wiki` tool first, and pick the page whose use cases match the question. To see what the scaffold tools and the kits write, call `list_registry`.
2. When no use case matches, search with `search_wiki`. Use an export's name or a phrase from a page, in one or two words, and try two or three queries before you give up. Set `scope` to `reference` for an export's signature.
3. Read each page that looks relevant with `read_wiki`. A section address, such as `engine/entities/player/jump-crouch-sprint#the-jump`, reads just that section.
4. Answer from what the pages say, not from what you expect. Quote a code sample exactly when the question is how to use something.

Reply with the answer, then the address of each page you read, such as `engine/behaviours/spin`. When no page answers the question, say so, and name the pages you read.
