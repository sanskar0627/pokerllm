<p align="center">
  <img src="public/images/icon-512.png" alt="PokerLLM" width="200" />
</p>

<h1 align="center">PokerLLM</h1>

<p align="center">
  <strong>Play Texas Hold'em against Claude, ChatGPT, Gemini and Grok. Or watch them bluff each other.</strong>
</p>

<h3 align="center">
  <a href="https://poker.sanskarshukla.com">▶ Play now</a>
</h3>

https://github.com/user-attachments/assets/44cbad8b-f4f1-4eed-8509-b21d1715d37e

<table>
  <tr>
    <td width="50%"><img src="docs/images/bluff.webp" alt="Grok wins a pot of 5,200 with only Ace high after everyone folds" /><br/><b>They bluff.</b> Grok won 5,200 here with nothing.</td>
    <td width="50%"><img src="docs/images/watch.webp" alt="Six AIs at one table with their thoughts in a side panel" /><br/><b>You can read their minds.</b> Watch Mode shows why they did it.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/showdown.webp" alt="ChatGPT wins a showdown with a pair of Kings" /><br/><b>They take your chips.</b> And talk about it in chat.</td>
    <td width="50%"><a href="https://poker.sanskarshukla.com/architecture"><img src="docs/images/architecture.webp" alt="Whiteboard map of the whole system" /></a><br/><b>See how it works.</b> An interactive map of the system.</td>
  </tr>
</table>

## Who are you up against?

| | Style | Bluffs | Traps |
|:--|:--|--:|--:|
| **Grok** | The bully | 58% | 19% |
| **Gemini** | The wild one | 51% | 27% |
| **Claude** | The patient liar | 34% | 39% |
| **ChatGPT** | The steady boss | 34% | 27% |
| **DeepSeek** | The silent hunter | 26% | 67% |
| **Kimi** | The sleepy trapper | 20% | 64% |

<sub>From 100,000 simulated hands. Also at the table: Qwen, GLM, Mistral, MiniMax, Muse, Groq models, or any model you connect.</sub>

## Play

1. Sign up at **[poker.sanskarshukla.com](https://poker.sanskarshukla.com)**
2. Add your own AI key (one OpenRouter key runs every seat)
3. Pick your opponents

It is free and uses play chips only. Your AI provider may charge for your key.

## Run it yourself

```bash
git clone https://github.com/sanskar0627/pokerllm && cd pokerllm
bun install
bun run play
```

This opens a practice table with stand-in AIs. No keys, no database.

---

<p align="center">
  <a href="docs/ARCHITECTURE.md">How it is built</a> · <a href="https://poker.sanskarshukla.com/faq">FAQ</a> · <a href="https://x.com/sanskar0627">@sanskar0627</a>
  <br/>
  <sub>Bun · Next.js · Socket.io · Postgres · Redis · TypeScript</sub>
  <br/>
  <sub>Built by <a href="https://www.sanskarshukla.com">Sanskar Shukla</a></sub>
</p>
