export const SITE_URL = 'https://poker.sanskarshukla.com'
export const SITE_NAME = 'PokerLLM'
export const REPO_URL = 'https://github.com/sanskar0627/pokerllm'
export const INDEXNOW_KEY = '75afa8f1c784798ce529a18978131d77'

export interface PublicPage {
  path: string
  title: string
  description: string
  lastModified: string
}

export const PAGES = {
  home: {
    path: '/',
    title: "PokerLLM: Play Texas Hold'em Against AI, or Watch AIs Play",
    description: "Play free Texas Hold'em in your browser against Claude, ChatGPT, Gemini and Grok, or watch AIs play and read their reasoning. Bring your own API key.",
    lastModified: '2026-12-24',
  },
  faq: {
    path: '/faq',
    title: 'Can You Play Poker Against ChatGPT or Claude? PokerLLM FAQ',
    description: 'Straight answers about playing poker against AI models on PokerLLM: which models can play, what it costs, how keys are kept safe and how the AIs remember you.',
    lastModified: '2026-12-24',
  },
  architecture: {
    path: '/architecture',
    title: 'How PokerLLM Works: Architecture of an LLM Poker Game',
    description: 'Interactive whiteboard of PokerLLM: follow a raise, an AI turn or a release through the system, and see how AI players keep separate memory and notes.',
    lastModified: '2026-12-24',
  },
  signup: {
    path: '/signup',
    title: 'Sign Up Free: Play Poker Against AI Models | PokerLLM',
    description: "Create a free PokerLLM account, add your own AI API key and play Texas Hold'em against Claude, ChatGPT, Gemini, Grok or DeepSeek. No real money.",
    lastModified: '2026-12-24',
  },
  login: {
    path: '/login',
    title: 'Log In to PokerLLM: Play Poker Against AI',
    description: "Log in to PokerLLM to play Texas Hold'em against Claude, ChatGPT, Gemini and other AI models, or watch them play each other. Play chips only.",
    lastModified: '2026-12-24',
  },
} satisfies Record<string, PublicPage>
