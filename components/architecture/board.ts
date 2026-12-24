export type NodeId =
  | 'you' | 'table' | 'caddy' | 'api' | 'socket' | 'live' | 'vault' | 'ai' | 'engine' | 'memory' | 'brain'
  | 'redis' | 'postgres' | 'google' | 'resend' | 'providers' | 'sentry' | 'github' | 'registry' | 'deploy'

export type EdgeId =
  | 'you-table' | 'table-caddy' | 'caddy-socket' | 'caddy-api' | 'api-vault' | 'api-google' | 'api-postgres' | 'api-resend'
  | 'memory-postgres' | 'socket-ai' | 'socket-engine' | 'socket-live' | 'engine-live' | 'live-redis' | 'ai-vault'
  | 'ai-memory' | 'ai-brain' | 'ai-engine' | 'ai-providers' | 'app-sentry' | 'github-registry' | 'github-deploy'
  | 'registry-deploy' | 'deploy-app'

export type Tone = 'blue' | 'green' | 'yellow' | 'violet' | 'orange' | 'red' | 'grey'
export type Point = [number, number]

export interface BoardNode {
  id: NodeId
  shape: 'box' | 'cylinder' | 'person'
  tone: Tone
  x: number; y: number; w: number; h: number
  title: string
  sub: string
  does: string
  why: string
  limit: string
  files?: string[]
}

export interface BoardEdge {
  id: EdgeId
  from: Point
  to: Point
  bend?: Point
  both?: boolean
  label?: string
  labelAt?: Point
}

export interface Step {
  path?: { edge: EdgeId; back?: boolean }[]
  packet?: string
  at: NodeId[]
  text: string
}

export interface Story { id: string; title: string; note: { x: number; y: number; w: number; h: number }; steps: Step[] }

export const FRAMES = [
  { id: 'server', title: 'One server, running Docker', x: 400, y: 36, w: 1240, h: 844 },
  { id: 'app', title: 'The app: one Bun process', x: 625, y: 78, w: 970, h: 574 },
]

export const NODES: BoardNode[] = [
  {
    id: 'you', shape: 'person', tone: 'grey', x: 95, y: 108, w: 165, h: 122, title: 'You', sub: '',
    does: 'One person per table, or nobody at all: in watch mode the AI models play each other.',
    why: 'One human keeps the rules simple. Every other seat is an AI running on that person’s own API keys, so the cost and the privacy question have one clear owner.',
    limit: 'Two friends cannot sit at the same table yet. The server already knows seats and rooms, so the missing parts are invites and a rule for who pays for the AI calls.',
  },
  {
    id: 'table', shape: 'box', tone: 'blue', x: 60, y: 320, w: 230, h: 100, title: 'Table page', sub: 'Next.js and React',
    does: 'Draws the table, the chat and the buttons. It shows the last state the server sent and sends your moves back.',
    why: 'The browser holds no rules that matter. If someone edits the page, the worst they can do is send a move that the server refuses.',
    limit: 'Every click waits for one trip to the server before the table changes. For poker that is fine. For a fast game it would not be.',
    files: ['app/game/[gameId]/page.tsx', 'hooks/useSocket.ts'],
  },
  {
    id: 'caddy', shape: 'box', tone: 'green', x: 440, y: 320, w: 140, h: 100, title: 'Caddy', sub: 'HTTPS',
    does: 'The front door. It ends HTTPS, renews the certificate by itself and passes pages and sockets to the app.',
    why: 'It handles certificates and WebSockets with a few lines of config. It also sets the real client address, which the rate limits depend on.',
    limit: 'It is one door on one machine. If the machine is gone, the site is gone. An outside check emails me when that happens.',
    files: ['Caddyfile'],
  },
  {
    id: 'api', shape: 'box', tone: 'blue', x: 660, y: 130, w: 240, h: 100, title: 'Pages and API', sub: 'login, profile, AI keys',
    does: 'Serves the pages and the ordinary requests: sign up, log in, saved keys, profile and stats.',
    why: 'These are rare, one-off requests, so plain HTTP fits them. They live in the same process as the game because one deploy is easier than two.',
    limit: 'A very busy API would share CPU with the live tables. Splitting them is a clean cut, since both sides only meet in the databases.',
    files: ['app/api', 'lib/auth.ts'],
  },
  {
    id: 'socket', shape: 'box', tone: 'yellow', x: 660, y: 320, w: 240, h: 100, title: 'Socket server', sub: 'checks, locks, timers',
    does: 'Runs the live tables. It checks who you are, checks every message, runs the turn clocks and sends each table its new state.',
    why: 'A table has to push: other players act, timers run out, cards turn over. With plain HTTP the page would have to keep asking.',
    limit: 'Locks and timers live in this one process. A second copy of the app would need sticky sessions and one owner per table.',
    files: ['server.ts', 'lib/socketAuth.ts'],
  },
  {
    id: 'live', shape: 'box', tone: 'yellow', x: 660, y: 510, w: 240, h: 100, title: 'Live tables', sub: 'a Map in memory',
    does: 'Holds every open game. All reads and writes during a hand happen here.',
    why: 'Reading memory takes no waiting, so a move can be checked and applied in one go, with no half-finished state in between.',
    limit: 'It can only be as big as one machine’s memory. Tables idle for an hour are cleared, and one person can have five open.',
    files: ['lib/store.ts'],
  },
  {
    id: 'vault', shape: 'box', tone: 'red', x: 990, y: 130, w: 240, h: 100, title: 'Key vault', sub: 'AES-256-GCM',
    does: 'Encrypts the API keys that players bring and opens them only when an AI has to act.',
    why: 'The owner’s id is mixed into the encryption. If a row is copied to another account, it cannot be opened there.',
    limit: 'The master secret sits in the server’s settings. Someone who owns the server owns the keys. The next step up is a separate key service.',
    files: ['lib/aiProviders/crypto.ts'],
  },
  {
    id: 'ai', shape: 'box', tone: 'violet', x: 990, y: 320, w: 240, h: 100, title: 'AI turn', sub: 'prompt, parse, check',
    does: 'Plays one AI seat at a time: collects what the model may know, asks it, reads the answer and checks the move.',
    why: 'Models are slow, wordy and sometimes wrong. This layer turns that into one legal move, every time, within two minutes.',
    limit: 'Turns are strictly one after another, so a table is as fast as its slowest model.',
    files: ['lib/llmOrchestrator.ts', 'lib/aiContext.ts'],
  },
  {
    id: 'engine', shape: 'box', tone: 'green', x: 990, y: 510, w: 240, h: 100, title: 'Game engine', sub: 'pure functions',
    does: 'Knows the rules of poker: dealing, blinds, legal bets, side pots and who wins.',
    why: 'State goes in, new state comes out, nothing else is touched. That makes the hardest part, all-ins with side pots, easy to test alone.',
    limit: 'Copying state on every move costs a little work. A poker table is small, so it does not show.',
    files: ['lib/gameEngine.ts', 'lib/handEvaluator.ts'],
  },
  {
    id: 'memory', shape: 'box', tone: 'violet', x: 1320, y: 130, w: 240, h: 100, title: 'AI memory', sub: 'reads on each player',
    does: 'Keeps each model’s thoughts in this hand, its notes from this game, and its best notes from past games.',
    why: 'Sending the whole history to a model is slow and expensive. A few ranked notes say more and cost less.',
    limit: 'Notes are matched by their words, not their meaning, so two very different sentences about the same habit can both be kept.',
    files: ['lib/aiMemory.ts', 'lib/permanentMemory.ts'],
  },
  {
    id: 'brain', shape: 'box', tone: 'violet', x: 1320, y: 510, w: 240, h: 100, title: 'Poker brain', sub: 'simulated hands',
    does: 'Plays out the rest of the hand hundreds of times and gives every option a value in chips.',
    why: 'Language models are poor at arithmetic and good at people. So the server does the maths and the model does the reading.',
    limit: 'It guesses opponents’ cards from their bets. Against a player with no history, that guess is only average.',
    files: ['lib/strategy.ts', 'lib/pokerMath.ts'],
  },
  {
    id: 'redis', shape: 'cylinder', tone: 'orange', x: 660, y: 730, w: 240, h: 116, title: 'Redis', sub: 'copies, kept one hour',
    does: 'Holds a copy of every open game, its chat and the AI notes, so a restart can pick up where it stopped.',
    why: 'These copies are written often and are worthless tomorrow. A database with an expiry date on every row fits that.',
    limit: 'A crash can lose the last quarter of a second. If Redis is down, the games go on, but a restart would then lose them.',
    files: ['lib/redis.ts', 'lib/store.ts'],
  },
  {
    id: 'deploy', shape: 'box', tone: 'grey', x: 990, y: 734, w: 240, h: 108, title: 'Deploy script', sub: 'swap, wait, or roll back',
    does: 'Takes one new version, swaps the app and waits until it answers. If it does not, the old version goes back.',
    why: 'Other sites run on this machine too, so a release may touch the poker app and nothing else.',
    limit: 'The swap takes a few seconds with the app off. Browsers reconnect by themselves, but it is not zero downtime.',
    files: ['scripts/deploy.sh'],
  },
  {
    id: 'google', shape: 'box', tone: 'grey', x: 660, y: -150, w: 240, h: 90, title: 'Google sign-in', sub: 'or email and password',
    does: 'Confirms who you are, so there is no password to remember.',
    why: 'Most people have an account already. Email and password is there for the rest.',
    limit: 'Someone who signs up both ways has to end up as one person. That merge needed the most careful checks in the login code.',
    files: ['lib/auth.ts'],
  },
  {
    id: 'postgres', shape: 'cylinder', tone: 'orange', x: 990, y: -166, w: 240, h: 116, title: 'Postgres', sub: 'Neon, kept for good',
    does: 'Stores what must last: accounts, encrypted keys, results and the AI’s long-term notes.',
    why: 'This data has owners and relations, and losing it would matter. Live hands never wait for it.',
    limit: 'It is hosted elsewhere, so it is slower than Redis. That is why no move at the table touches it.',
    files: ['prisma/schema.prisma'],
  },
  {
    id: 'resend', shape: 'box', tone: 'grey', x: 380, y: -150, w: 200, h: 90, title: 'Resend', sub: 'email',
    does: 'Sends the verification and password emails, and tells me when a new player arrives.',
    why: 'Landing in the inbox is a full-time job. I would rather not run a mail server.',
    limit: 'The free plan has a daily limit, so my own alerts are capped and can never use up the sign-up emails.',
    files: ['lib/email.ts'],
  },
  {
    id: 'providers', shape: 'box', tone: 'violet', x: 1710, y: 306, w: 260, h: 128, title: 'AI models', sub: 'Claude, GPT, Gemini, Grok…',
    does: 'The opponents. Each seat calls its own provider with the player’s own key.',
    why: 'Nearly all of them speak one of three formats, so a new provider is one entry in a list and no new code.',
    limit: 'Providers fail in different ways. After three failures in a row a seat rests for a minute and plays on the odds alone.',
    files: ['lib/llmClient.ts', 'lib/aiProviders/catalog.ts'],
  },
  {
    id: 'sentry', shape: 'box', tone: 'red', x: 1710, y: 510, w: 260, h: 100, title: 'Sentry', sub: 'errors and uptime',
    does: 'Collects errors from the server and the browser, and checks the site from outside every minute.',
    why: 'A dead server cannot report itself, so the check has to come from somewhere else.',
    limit: 'I send errors only. Logs and traces would help me debug, but the logs contain hidden cards, so they stay home.',
    files: ['lib/sentryPrivacy.ts', 'lib/monitoring.ts'],
  },
  {
    id: 'github', shape: 'box', tone: 'blue', x: 1710, y: 740, w: 260, h: 100, title: 'GitHub Actions', sub: 'test, then build',
    does: 'Runs every test on each push to main. Only if all of them pass does it build and release.',
    why: 'The tests play whole games against a fake AI, so they need no keys, cost nothing and give the same answer every time.',
    limit: 'A fake AI is polite. Odd behaviour from a real provider only shows up in production.',
    files: ['.github/workflows/ci.yml', 'e2e'],
  },
  {
    id: 'registry', shape: 'box', tone: 'grey', x: 1710, y: 906, w: 260, h: 90, title: 'Image store', sub: 'one image per commit',
    does: 'Keeps the exact image that passed the tests, named after its commit.',
    why: 'The server runs the same image that was built and never builds anything itself, so other sites on it keep their CPU.',
    limit: 'The image is large, about 1.5 GB, because it carries all packages. A slimmer one would release faster.',
    files: ['Dockerfile'],
  },
]

export const EDGES: BoardEdge[] = [
  { id: 'you-table', from: [170, 238], to: [172, 312] },
  { id: 'table-caddy', from: [298, 370], to: [432, 370], both: true, label: 'WebSocket', labelAt: [346, 348] },
  { id: 'caddy-socket', from: [588, 370], to: [652, 370], both: true },
  { id: 'caddy-api', from: [540, 312], to: [652, 190], bend: [-14, -26] },
  { id: 'api-vault', from: [908, 180], to: [982, 180] },
  { id: 'api-google', from: [770, 122], to: [770, -52], both: true },
  { id: 'api-postgres', from: [868, 122], to: [1004, -44], bend: [-10, -14], both: true },
  { id: 'api-resend', from: [690, 122], to: [540, -52], bend: [10, -16] },
  { id: 'memory-postgres', from: [1410, 122], to: [1238, -84], bend: [8, -40], both: true },
  { id: 'socket-ai', from: [908, 370], to: [982, 370] },
  { id: 'socket-engine', from: [872, 428], to: [1000, 502], bend: [6, 6] },
  { id: 'socket-live', from: [770, 428], to: [770, 502], both: true },
  { id: 'engine-live', from: [982, 562], to: [908, 562] },
  { id: 'live-redis', from: [780, 618], to: [780, 722], both: true },
  { id: 'ai-vault', from: [1110, 238], to: [1110, 312] },
  { id: 'ai-memory', from: [1214, 312], to: [1334, 238], bend: [-4, -8], both: true },
  { id: 'ai-brain', from: [1214, 428], to: [1334, 502], bend: [-4, 8], both: true },
  { id: 'ai-engine', from: [1110, 428], to: [1110, 502] },
  { id: 'ai-providers', from: [1238, 370], to: [1702, 370], both: true, label: 'prompt out, JSON back', labelAt: [1450, 346] },
  { id: 'app-sentry', from: [1602, 560], to: [1702, 560] },
  { id: 'github-registry', from: [1840, 848], to: [1840, 898] },
  { id: 'github-deploy', from: [1702, 788], to: [1238, 788], label: 'SSH key for one command', labelAt: [1440, 766] },
  { id: 'registry-deploy', from: [1702, 952], to: [1150, 850], bend: [-120, 40] },
  { id: 'deploy-app', from: [1110, 728], to: [1110, 660] },
]

export const STORIES: Story[] = [
  {
    id: 'raise', title: 'You press Raise', note: { x: 44, y: 486, w: 336, h: 380 },
    steps: [
      { path: [{ edge: 'you-table' }], packet: 'raise 600', at: ['you', 'table'], text: 'You raise to 600. The page helps you pick a legal amount, but it decides nothing.' },
      { path: [{ edge: 'table-caddy' }, { edge: 'caddy-socket' }], packet: 'raise 600', at: ['table', 'caddy', 'socket'], text: 'The move travels on a WebSocket that is already open. Caddy handles HTTPS and passes it on to the app.' },
      { at: ['socket'], text: 'The server trusts nothing. It checks your session, the shape of the message, the rate limit and that this is your seat. Then it locks this one table.' },
      { path: [{ edge: 'socket-engine' }], packet: 'state + move', at: ['socket', 'engine'], text: 'The engine is made of pure functions: old state and move go in, new state comes out. An illegal move throws an error and changes nothing.' },
      { path: [{ edge: 'engine-live' }], packet: 'new state', at: ['engine', 'live'], text: 'The new state replaces the old one in memory. No database is involved, so nobody waits.' },
      { path: [{ edge: 'live-redis' }], packet: 'copy', at: ['live', 'redis'], text: 'A copy goes to Redis within a quarter of a second, and at once when a hand ends. The table does not wait for that either.' },
      { path: [{ edge: 'caddy-socket', back: true }, { edge: 'table-caddy', back: true }], packet: 'your view', at: ['socket', 'caddy', 'table'], text: 'Your browser gets the new state with the other hands masked. Hidden cards never leave the server, so there is nothing to find in the dev tools.' },
    ],
  },
  {
    id: 'ai-turn', title: 'An AI takes its turn', note: { x: 44, y: 486, w: 336, h: 380 },
    steps: [
      { path: [{ edge: 'socket-ai' }], packet: 'Claude to act', at: ['socket', 'ai'], text: 'Each table has one loop for AI turns, so two models can never act at the same time. A two-minute clock starts.' },
      { path: [{ edge: 'ai-memory', back: true }], packet: 'notes', at: ['memory', 'ai'], text: 'First, what does this model know? Its own thoughts in this hand, its reads from this game, and notes from past games with you.' },
      { path: [{ edge: 'ai-brain' }], packet: 'cards + bets', at: ['ai', 'brain'], text: 'The poker brain plays the rest of the hand hundreds of times, against cards that fit how each opponent has been betting.' },
      { path: [{ edge: 'ai-brain', back: true }], packet: 'call is +240', at: ['brain', 'ai'], text: 'Every option comes back with a value in chips. Models are weak at this kind of maths, so the server does it for them.' },
      { path: [{ edge: 'ai-vault' }], packet: 'your key', at: ['vault', 'ai'], text: 'Your own API key is opened in memory, for your table only.' },
      { path: [{ edge: 'ai-providers' }], packet: 'prompt', at: ['ai', 'providers'], text: 'The prompt has the cards this seat can see, the odds, the legal raise sizes, the notes and the chat. It never has another player’s cards.' },
      { path: [{ edge: 'ai-providers', back: true }], packet: '{ raise 900 }', at: ['providers', 'ai'], text: 'The answer has to be JSON: a move, a reason and maybe some trash talk. An unusable answer gets one retry.' },
      { at: ['ai'], text: 'If the model wants to throw chips away, a safety net swaps the move. If the provider is slow or down, autopilot plays on the odds. The table never freezes.' },
      { path: [{ edge: 'ai-engine' }], packet: 'raise 900', at: ['ai', 'engine'], text: 'The move goes through the same engine as yours. The AI gets no special rules.' },
      { path: [{ edge: 'engine-live' }, { edge: 'socket-live', back: true }, { edge: 'caddy-socket', back: true }, { edge: 'table-caddy', back: true }], packet: 'raise + taunt', at: ['engine', 'live', 'socket', 'caddy', 'table'], text: 'The move and the chat line reach your screen. In watch mode you also see the model’s private reasoning.' },
    ],
  },
  {
    id: 'memory', title: 'The AI remembers you', note: { x: 1650, y: -178, w: 336, h: 390 },
    steps: [
      { path: [{ edge: 'ai-memory' }], packet: 'bluffs rivers', at: ['ai', 'memory'], text: 'While it plays, a model can write a short note about anyone at the table. For example: you bluff on the river.' },
      { at: ['memory'], text: 'If it notices the same thing again, the note gets stronger. If it notices the opposite, the note gets weaker. There is room for eight notes per opponent.' },
      { path: [{ edge: 'ai-providers' }, { edge: 'ai-providers', back: true }], packet: 'review the hand', at: ['ai', 'providers'], text: 'After the first hand, every third hand and every big pot, the model looks back at what it did and what it should learn.' },
      { path: [{ edge: 'memory-postgres' }], packet: 'best notes', at: ['memory', 'postgres'], text: 'When the game ends, or when you leave, the best notes are saved, each marked with who it is about.' },
      { path: [{ edge: 'memory-postgres', back: true }], packet: 'who is seated?', at: ['postgres', 'memory'], text: 'Next time it loads only the notes about players who are at the table. That keeps the prompt short.' },
      { at: ['memory', 'postgres'], text: 'Memory belongs to one user and one model. What Claude learns about you never reaches another person’s Claude.' },
    ],
  },
  {
    id: 'key', title: 'You add an API key', note: { x: 44, y: 486, w: 336, h: 380 },
    steps: [
      { path: [{ edge: 'table-caddy' }, { edge: 'caddy-api' }], packet: 'your key', at: ['table', 'caddy', 'api'], text: 'You paste your key in settings. It goes over HTTPS to the API, which first checks your session and that the request came from this site.' },
      { at: ['api', 'providers'], text: 'The server asks the provider if the key works. You may give your own address too, but never one that leads into a private network.' },
      { path: [{ edge: 'api-vault' }], packet: 'your key', at: ['api', 'vault'], text: 'The vault encrypts it with AES-256-GCM and mixes your user id in.' },
      { path: [{ edge: 'api-postgres' }], packet: 'scrambled', at: ['api', 'postgres'], text: 'Only the encrypted form is stored. If that row were copied to another account, it could not be opened there.' },
      { at: ['vault'], text: 'No request can ever read the key back, not even yours. It is opened only when one of your AI seats has to act.' },
    ],
  },
  {
    id: 'restart', title: 'The server restarts mid-hand', note: { x: 44, y: 486, w: 336, h: 380 },
    steps: [
      { at: ['live'], text: 'Every table lives in memory, so a stopped process would lose them all. This is how it does not.' },
      { path: [{ edge: 'live-redis' }], packet: 'all games', at: ['live', 'redis'], text: 'On a planned stop, every open table is written out first. After a crash, the copies in Redis are at most a quarter of a second old.' },
      { path: [{ edge: 'live-redis', back: true }], packet: 'all games', at: ['redis', 'live'], text: 'The new process loads the games, the chat and the AI notes before it opens its doors.' },
      { path: [{ edge: 'table-caddy' }, { edge: 'caddy-socket' }], packet: 'same table, please', at: ['table', 'caddy', 'socket'], text: 'Your browser reconnects by itself and asks for its table.' },
      { path: [{ edge: 'caddy-socket', back: true }, { edge: 'table-caddy', back: true }], packet: 'state + chat', at: ['socket', 'caddy', 'table'], text: 'It gets the hand exactly as it was, plus the last 100 chat lines.' },
      { path: [{ edge: 'socket-ai' }], packet: 'your turn again', at: ['socket', 'ai'], text: 'If an AI was thinking, its turn starts over. A watchdog looks for stuck tables every ten seconds and repairs them.' },
    ],
  },
  {
    id: 'release', title: 'A push goes live', note: { x: 420, y: 908, w: 640, h: 190 },
    steps: [
      { at: ['github'], text: 'A push to main starts the tests: types, lint, unit tests and whole games played against a fake AI. One failure stops everything here.' },
      { path: [{ edge: 'github-registry' }], packet: 'image', at: ['github', 'registry'], text: 'The app is built once and stored under the id of its commit.' },
      { path: [{ edge: 'github-deploy' }], packet: 'commit id', at: ['github', 'deploy'], text: 'GitHub logs in to the server with a key that can run one script and nothing else. A stolen key could not even list a folder.' },
      { path: [{ edge: 'registry-deploy' }], packet: 'image', at: ['registry', 'deploy'], text: 'The server downloads that exact image. It never builds anything itself.' },
      { path: [{ edge: 'deploy-app' }], packet: 'swap', at: ['deploy', 'live', 'socket'], text: 'The script swaps the poker app only, and waits until it answers. Open tables come back from Redis.' },
      { at: ['deploy'], text: 'If the new version does not answer, the old one goes back by itself and the release is marked as failed.' },
      { at: ['sentry', 'caddy'], text: 'After that, Sentry visits the site from outside every minute and emails me if it stops answering.' },
    ],
  },
]

export const cubic = ({ from, to, bend = [0, 0] }: Pick<BoardEdge, 'from' | 'to' | 'bend'>): [Point, Point, Point, Point] => {
  const at = (t: number): Point => [from[0] + (to[0] - from[0]) * t + bend[0], from[1] + (to[1] - from[1]) * t + bend[1]]
  return [from, at(1 / 3), at(2 / 3), to]
}
