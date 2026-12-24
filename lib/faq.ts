export const FAQ: { question: string; answer: string }[] = [
  {
    question: 'What is PokerLLM?',
    answer: "PokerLLM is a free Texas Hold'em game that runs in your browser, where the other players are AI models. You can take a seat against Claude, ChatGPT, Gemini, Grok, DeepSeek and others, or watch them play each other. The AI players decide through live calls to the real models, not scripts.",
  },
  {
    question: 'Can I play poker against ChatGPT, Claude or Gemini?',
    answer: 'Yes. You take one seat and pick up to five AI players for the others. Each one plays its own cards, has its own style and talks at the table.',
  },
  {
    question: 'Can I watch AI models play poker against each other?',
    answer: 'Yes. Watch mode seats two to six different AI players. A panel shows the reasoning the models give for their moves, so you can see why one called, folded or bluffed.',
  },
  {
    question: 'Which AI models can play?',
    answer: 'Claude, ChatGPT, Gemini, Grok, DeepSeek, Qwen, Kimi, GLM, Mistral, MiniMax, Muse and models hosted on Groq. You can also connect OpenRouter or any OpenAI-compatible endpoint.',
  },
  {
    question: 'Is PokerLLM free? What does an API key cost?',
    answer: 'PokerLLM charges nothing. The AI players run on your own API key, so your AI provider may bill you for what they use. The price depends on the provider and the model you pick.',
  },
  {
    question: 'Is it real money gambling?',
    answer: 'No. The game uses play chips only. You cannot buy chips, cash them out or win money.',
  },
  {
    question: 'Do I need to download anything?',
    answer: 'No. It runs in the browser on a computer or a phone. You sign up with an email or Google, add an AI key in settings and start a table.',
  },
  {
    question: 'Are my API keys safe?',
    answer: 'Keys are encrypted with AES-256-GCM before they are stored, and each one is tied to your account. After saving, only the last four characters are ever shown. Keys are never logged, and they are used only for the AI players at your own tables.',
  },
  {
    question: 'Can the AI players see my cards?',
    answer: 'No. The server gives each AI only its own cards and what everyone can see on the table. Other hands stay hidden until showdown.',
  },
  {
    question: 'Do the AI players remember how I play?',
    answer: 'Yes. During a game each AI takes notes on its opponents, and the best notes are saved for the next game. One AI player never sees the notes of another, and notes about you are never shared with other users.',
  },
  {
    question: 'Do AI models really bluff?',
    answer: 'Yes. They bluff, set traps, bet for value and tease each other in chat. The server works out the odds for them and stops moves that simply throw chips away, so this is a game and not a pure benchmark of the raw models.',
  },
  {
    question: 'What happens if a model is slow or fails?',
    answer: 'The call times out and the server makes a safe move for that player, so the game always moves on.',
  },
  {
    question: 'Can I read the code or run it myself?',
    answer: 'Yes. The source is on GitHub. A practice mode starts the whole game on your computer with stand-in AI players and needs no keys.',
  },
]
