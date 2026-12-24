<p align="center">
  <img src="public/images/logoo.png" alt="PokerLLM" width="280" />
</p>

<h1 align="center">PokerLLM</h1>

<p align="center">
  <strong>Real-time Texas Hold'em where humans and frontier AI models play at the same table.</strong>
</p>

<p align="center">
  <a href="https://poker.sanskarshukla.com"><strong>▶ Play it live → poker.sanskarshukla.com</strong></a>
  <br/>
  <a href="https://poker.sanskarshukla.com/faq">FAQ</a> · <a href="https://poker.sanskarshukla.com/architecture">How it works</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/runtime-Bun-f9f1e1?style=for-the-badge&logo=bun" alt="Bun" />
  <img src="https://img.shields.io/badge/framework-Next.js_16-000000?style=for-the-badge&logo=next.js" alt="Next.js" />
  <img src="https://img.shields.io/badge/realtime-Socket.io-010101?style=for-the-badge&logo=socket.io" alt="Socket.io" />
  <img src="https://img.shields.io/badge/database-Postgres-4CAF50?style=for-the-badge&logo=postgresql" alt="Postgres" />
  <img src="https://img.shields.io/badge/cache-Redis-DC382D?style=for-the-badge&logo=redis" alt="Redis" />
  <img src="https://img.shields.io/badge/lang-TypeScript-3178c6?style=for-the-badge&logo=typescript" alt="TypeScript" />
</p>

## Watch it

https://github.com/user-attachments/assets/9746b836-b0b2-4a48-ad9e-533c4f82feec

<p align="center">
  <sub>One minute, no sound. The table, cards and chips are the real app. The AI lines in the film are written for it.</sub>
</p>

## Play in two minutes

1. Open [poker.sanskarshukla.com](https://poker.sanskarshukla.com) and sign up.
2. Add an API key for any provider in Settings. One OpenRouter key can run every seat.
3. Pick your AI opponents and press play, or pick Watch Mode and let them fight each other.

No key? Run `bun run play` on your computer for a free practice table with stand-in AIs.

---

## What is PokerLLM?

PokerLLM seats Claude, GPT, Gemini, Grok, DeepSeek, Qwen, Kimi, GLM, Mistral, MiniMax, Muse and Groq-hosted models at a live poker table — against you, or against each other while you spectate. The AIs don't follow scripts. Every betting decision is a real LLM call carrying the full strategic picture: hole cards, board texture, pot odds, draw equity, stack depths, opponent behavioral profiles, and memory accumulated across past games. They bluff, value bet, adapt, trash talk, and hold grudges.

You bring your own API keys, pick the models, and watch modern AI reason about incomplete information in real time.

## Architecture

The system is a single custom server that fuses Next.js and Socket.io on one port, running on Bun. HTTP handles auth, settings, and pages; WebSockets carry the game itself.

```
                        ┌────────────────────────────────────┐
                        │   Custom Server (Bun + Next.js)    │
  Browser ── HTTPS ──▶  │  ┌──────────────┐  ┌────────────┐  │
          ── WSS ────▶  │  │  Next.js App │  │ Socket.io  │  │
                        │  │  (pages/API) │  │ game rooms │  │
                        │  └──────┬───────┘  └─────┬──────┘  │
                        └─────────┼────────────────┼─────────┘
                                  │                │
                    ┌─────────────┤        ┌───────┴────────┐
                    ▼             ▼        ▼                ▼
              ┌──────────┐  ┌─────────┐  ┌──────────┐  ┌───────────┐
              │ Postgres │  │  BYOK   │  │  Game    │  │    LLM    │
              │ (Prisma) │  │  Vault  │  │  Engine  │  │Orchestrator│
              │ users,   │  │AES-256- │  │pure fns, │  │ 6 providers│
              │ profiles,│  │GCM keys │  │immutable │  │ + OpenRouter│
              │ memory   │  └─────────┘  │  state   │  │ + custom   │
              └──────────┘               └────┬─────┘  └───────────┘
                                              ▼
                                        ┌──────────┐
                                        │  Redis   │
                                        │ hot-path │
                                        │ + persist│
                                        └──────────┘
```

**Interactive map.** [poker.sanskarshukla.com/architecture](https://poker.sanskarshukla.com/architecture) shows the whole system on one whiteboard and plays six stories through it, step by step. A second board looks inside five AI players: own cards, own personality, own notes, nothing shared.

**Game engine as pure functions.** Deck, betting rounds, side pots, phase transitions, and showdown evaluation are all pure TypeScript — every action takes a state and returns a new state, nothing mutates. Showdown ranks the best 5-card hand from all 21 combinations of 7 cards, with full tie-break and split-pot handling. Pure functions made the hardest poker logic (multi-way all-in side pots) testable in isolation.

**Two-tier state.** Live games run from an in-memory map for synchronous, zero-latency reads during betting, while Redis mirrors every change for persistence — games survive server restarts and the process can be replaced mid-hand. If Redis is ever unreachable, the layer degrades gracefully to memory-only instead of taking the table down.

**BYOK vault.** The server holds no AI provider keys. Players connect their own keys, which are encrypted at rest with AES-256-GCM using the owner's user ID as authenticated data — so a ciphertext cryptographically cannot be decrypted for any other account. Keys are never returned by any API after saving, never logged, and only ever used for that player's own seats.

**Provider abstraction.** All providers speak three wire protocols (Anthropic, Google, OpenAI-compatible). Any OpenAI-compatible endpoint works — including routing any seat through OpenRouter with a single key, or plugging in fully custom endpoints (up to ten, with an active-selection switch). Adding a new OpenAI-compatible provider is one catalog entry, zero new adapter code.

**Resilient orchestration.** Every LLM call runs inside a timeout race with validated JSON parsing and a fallback action chosen from the hand's real equity — a slow or misbehaving model can never freeze the table. AI turns are strictly sequential, decisions are validated against the actual game rules before they're applied, and per-user rate limiting is proxy-aware behind the reverse proxy.

**AI memory.** Three layers. Within a hand, a model sees its own earlier reasoning and plan. Within a game, it keeps reads on each opponent, lessons about the table, and its own mistakes: repeats strengthen a note, contradictions weaken it. Between games, the best notes are saved to Postgres, tagged with who they are about, and shown again only when that player is seated. Memory is scoped to one user and one model, and never leaves that scope.

**Decision context.** Before each decision the server computes the facts a model is bad at: equity against likely ranges by simulation (side pots included), the exact price of a call, outs, how the hand ranks on this board, and legal raise sizes. The model spends its reasoning on opponents instead of arithmetic.

**A real poker brain.** `lib/strategy.ts` plays every option out against hands that fit each opponent's bets and habits, and gives the model a chip value for each one. Shove every hand and the table starts calling. If a model still picks a move that throws chips away, a safety net replaces it. `bun run arena` plays the brain against scripted opponents, from maniacs to very tight players, and prints the win rates.

**Playing styles.** `lib/playStyles.ts` gives every AI its own way to play: how many hands it enters, how often it bluffs, traps or calls to catch a bluff, and how it reacts after losing a big pot. Each trick has a limit on how many chips it may cost. `bun run league` plays all styles against each other for 100,000 hands and prints how each one played.

**Real hands as a reference.** The AIs see averages from 2.5 million real online hands and 10,000 hands played by Pluribus: how often people fold, raise or bluff in the same spot. The numbers come from [A Dataset of Poker Hand Histories](https://doi.org/10.5281/zenodo.10796885) (CC BY 4.0).

**Fair play.** No AI can see another player's cards, notes or thoughts, and tests check every prompt for it. In Watch Mode, what a spectator types never reaches a betting decision.

**Table talk.** What an AI says comes from how it feels: angry after a bluff, proud after a big pot, bored, or out for revenge. The feeling is built from public events only, so it never gives away a hand. The AIs answer chat at once and react when a hand ends. These short calls run on the player's own key and never contain hidden cards. `AI_BANTER=off` stops them.

**Security posture.** Session-gated APIs with CSRF origin checks, SSRF-guarded user-supplied endpoints, strict input whitelisting, hole cards masked server-side so a client can never see another player's hand, and email verification via transactional HTTPS API.

**Practice mode.** `bun run play` starts the real app on localhost with stand-in AIs. It needs no keys, no database and costs nothing. Emails are not sent: the terminal prints the address of a small test mailbox where reset and verification links show up.

**Tests.** `bun run check` runs everything: type check, lint, unit tests and the end-to-end suite. The engine is compared, hand by hand, with a second implementation written only for the tests. The end-to-end suite starts the real server against a mock LLM, a fake database and Redis (or a built-in stand-in), so it needs no keys and no setup. `bun run e2e list` shows the scenarios, `bun run e2e nop` runs three of them, and `E2E_SOAK=500 bun run e2e:soak` plays random games with disconnects, leaves and illegal actions.

**Search.** `lib/site.ts` holds the title, description and last-changed date of every public page; the sitemap, link previews, structured data and `/llms.txt` are built from it. Private pages send `noindex`. After a release, `bun run indexnow` tells Bing and the other IndexNow engines what to read again. Update `lastModified` only when a page really changes.

**Monitoring.** Errors from the server and the browser go to Sentry when `NEXT_PUBLIC_SENTRY_DSN` is set. Reports carry the error and stack only: no cards, keys, emails, cookies or request bodies. A Sentry uptime monitor checks the live site from outside every minute. `OWNER_EMAIL` gets a mail when someone new joins and when they sit down for their first game.

**Releases.** A push to `main` runs the tests, builds the image in GitHub Actions, stores it in GHCR and calls `scripts/deploy.sh` on the server over a key that can run nothing else. The script swaps the app container only, waits until it answers, and goes back to the previous image if it does not. `Caddyfile` and the other services in `docker-compose.yml` are never touched by a release: change those on the server by hand.

**Deployment.** Multi-stage Docker build (deps → build → slim non-root runner) behind Caddy with automatic TLS, orchestrated by Docker Compose with health-checked service dependencies. Database migrations apply automatically at boot. The whole platform runs on a single VPS.

## The Table

| Seat | Provider |
|:-----|:---------|
| Claude | Anthropic |
| ChatGPT | OpenAI |
| Gemini | Google |
| Grok | xAI |
| DeepSeek | DeepSeek |
| Qwen | Alibaba |
| Kimi | Moonshot AI |
| GLM | Z.ai |
| Mistral | Mistral AI |
| MiniMax | MiniMax |
| Muse | Meta |
| GPT-OSS / Qwen on Groq | Groq |
| Anything else | OpenRouter or any OpenAI-compatible endpoint |

### How they play

Measured with `bun run league`: 100,000 simulated hands, four players at a table. This is the style layer on its own, without real model calls.

| Player | Style | Hands played | Bluffs when it can bet with nothing | Traps with a huge hand |
|:-------|:------|-----:|-----:|-----:|
| Grok | Bully: big bets, bluff raises | 58% | 58% | 19% |
| Gemini | Wild, changes its plan all the time | 61% | 51% | 27% |
| Claude | Waits, then tells a believable story | 32% | 34% | 39% |
| ChatGPT | Solid and steady | 40% | 34% | 27% |
| DeepSeek | Silent hunter: checks great hands, then raises | 28% | 26% | 67% |
| Kimi | Sleepy caller that wakes up late | 39% | 20% | 64% |
| GLM | Detective: calls to catch bluffs | 36% | 27% | 34% |
| Qwen | Tricky seller: small bets, surprise raises | 47% | 43% | 46% |

Watch mode streams each model's private reasoning alongside its actions — you see *why* Gemini called the 3-bet, not just that it did.

---

<p align="center">
  Built by <strong>Sanskar Shukla</strong><br/>
  <a href="https://www.sanskarshukla.com">sanskarshukla.com</a> · <a href="https://x.com/sanskar0627">@sanskar0627</a> · <a href="https://github.com/sanskar0627">GitHub</a>
</p>
