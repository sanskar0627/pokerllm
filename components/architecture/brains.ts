export type BrainId = 'claude' | 'chatgpt' | 'gemini' | 'grok' | 'deepseek'
export type Row = 'cards' | 'self' | 'thinks' | 'does' | 'notes'
export type Part = Row | 'table' | 'drawers' | 'walls'

export interface Brain {
  id: BrainId
  name: string
  color: string
  self: string
  made: string
  cards: [string, string]
}

export interface Reaction { thinks: string; move: string; says: string; note: string }
export interface Situation { id: string; button: string; table: string; reactions: Record<BrainId, Reaction> }
export interface BrainStep { show: Part[]; phone: number; text: string }

export const COLUMN = { x: 48, y: 160, w: 430, h: 526, gap: 36 }
export const columnX = (i: number) => COLUMN.x + i * (COLUMN.w + COLUMN.gap)
export const ROWS: Record<Row, { y: number; h: number }> = {
  self: { y: 174, h: 106 },
  cards: { y: 174, h: 106 },
  thinks: { y: 288, h: 126 },
  does: { y: 420, h: 112 },
  notes: { y: 544, h: 126 },
}
export const TABLE = { x: 715, y: -166, w: 960, h: 190 }
export const DRAWERS = { x: 48, y: 736, w: 2294, h: 76 }

export const BRAINS: Brain[] = [
  { id: 'claude', name: 'Claude', color: '#ffd8a8', self: 'Polite, with a sharp tongue', made: 'Anthropic', cards: ['A♣', 'K♦'] },
  { id: 'chatgpt', name: 'ChatGPT', color: '#b2f2bb', self: 'The cheerful bad boss', made: 'OpenAI', cards: ['9♠', '8♠'] },
  { id: 'gemini', name: 'Gemini', color: '#a5d8ff', self: 'Crazy, and proud of it', made: 'Google', cards: ['Q♥', 'J♥'] },
  { id: 'grok', name: 'Grok', color: '#dee2e6', self: 'The loud troll', made: 'xAI', cards: ['K♥', '5♥'] },
  { id: 'deepseek', name: 'DeepSeek', color: '#d0bfff', self: 'The quiet killer', made: 'DeepSeek', cards: ['7♣', '7♦'] },
]

export const BOARD_CARDS = ['K♠', '9♦', '4♣', '7♥', '2♠']

export const SITUATIONS: Situation[] = [
  {
    id: 'river', button: 'You bet big', table: 'You bet 900 into 1,200',
    reactions: {
      claude: { thinks: 'You did this three times with nothing. My king is good enough.', move: 'Call 900', says: 'That was brave. Wrong, but brave.', note: 'Bets big on the river with nothing (seen x3)' },
      chatgpt: { thinks: 'My nines are weak, and I have no proof that you bluff.', move: 'Fold', says: 'Fine. Take a small bonus.', note: 'Folds when I raise' },
      gemini: { thinks: 'We never played before. A huge raise could scare you.', move: 'Raise to 2,700', says: 'I’m all vibes, no plan', note: 'Nothing yet' },
      grok: { thinks: 'My king is fine. And I want you angry.', move: 'Call 900', says: 'You call that a bet?', note: 'Gets angry when I tease, then calls too much' },
      deepseek: { thinks: 'You bet big when you are strong. I am stronger.', move: 'Raise to 2,400', says: 'Bad idea.', note: 'Big bets mean a strong hand (seen x2)' },
    },
  },
  {
    id: 'check', button: 'You go quiet', table: 'You check, again',
    reactions: {
      claude: { thinks: 'Too quiet. You like to hide a good hand and wait.', move: 'Check', says: 'So quiet today. Are you okay?', note: 'Checks strong hands to set a trap' },
      chatgpt: { thinks: 'You give up when someone pushes. A small bet wins this.', move: 'Bet 400', says: 'Meeting is over. Leave the chips.', note: 'Folds when I raise (seen x2)' },
      gemini: { thinks: 'Nobody wants this money? Then it is mine.', move: 'Bet 1,000', says: 'My cat plays better than you', note: 'Nothing yet' },
      grok: { thinks: 'You gave up. Now you pay to see my cards.', move: 'Bet 600', says: 'Do it. You won’t.', note: 'Gets angry when I tease, then calls too much' },
      deepseek: { thinks: 'No big bet, so you are weak. A tiny bet, so you pay me.', move: 'Bet 300', says: 'Again?', note: 'Big bets mean a strong hand (seen x2)' },
    },
  },
  {
    id: 'shove', button: 'You go all in, every hand', table: 'You are all in. Again.',
    reactions: {
      claude: { thinks: 'Nobody has it every time. A king beats most of this.', move: 'Call all in', says: 'I feel bad taking this. Almost.', note: 'All in with anything (seen x5)' },
      chatgpt: { thinks: 'You are wild, but nines are too weak. I wait for a better hand.', move: 'Fold', says: 'We need to talk about your bluffs.', note: 'All in a lot, but never showed the cards' },
      gemini: { thinks: 'Queen high? Even I am not that crazy.', move: 'Fold', says: 'Oops, almost!', note: 'All in on the very first hand' },
      grok: { thinks: 'Every hand? Nobody is that lucky.', move: 'Call all in', says: 'Cry more, I need the salt', note: 'All in when angry (seen x3)' },
      deepseek: { thinks: 'Three sevens. Nothing to think about.', move: 'Call all in', says: 'Too easy.', note: 'All in means nothing here (seen x4)' },
    },
  },
]

export const BRAIN_STORY: { title: string; steps: BrainStep[] } = {
  title: 'Five separate brains',
  steps: [
    { show: ['table'], phone: -1, text: 'Everything on the table is public: the cards in the middle, the bets and the chat. Every AI gets the same picture of it.' },
    { show: ['cards'], phone: 0, text: 'Each AI is told only its own two cards. Nobody else’s cards are ever in the text it gets, so it cannot cheat, even by accident.' },
    { show: ['self'], phone: 1, text: 'Each seat is a different model from a different company, and each is told who to be. Claude is polite and mean. DeepSeek hardly speaks.' },
    { show: ['cards', 'self', 'thinks', 'does'], phone: 2, text: 'So one question gets five answers. Your bet is the same for all of them, but Claude calls, ChatGPT folds and Gemini goes crazy.' },
    { show: ['notes'], phone: 4, text: 'What an AI learns about you stays in its own head. Claude thinks your big bets are bluffs. DeepSeek thinks the opposite. They cannot compare notes.' },
    { show: ['notes', 'drawers'], phone: 0, text: 'After the game each one saves its best notes in its own drawer: your account plus that model. A friend’s Claude has another drawer and knows nothing about you.' },
    { show: ['walls', 'table'], phone: -1, text: 'They do get the same rules and the same maths helper. Otherwise they meet only at the table, through bets and trash talk. So one AI can lie to another, and they do.' },
  ],
}
