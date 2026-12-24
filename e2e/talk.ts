import { AI_PERSONALITIES } from '../lib/aiPersonas'

export type TalkKind = 'banter' | 'decision'
export interface Move { action: string; amount: number }
type Pool = Record<string, string>
interface Memo { by: string; topic: string; to?: string; about?: string; human?: string }
export interface TalkMemory {
  used: Set<string>
  recent: string[]
  uses: Map<string, number>
  memos: Map<string, Memo>
  done: Map<string, number>
  peaks: Map<string, number>
  answered: Set<string>
  winner?: { name: string; amount: number }
  cheers: Map<string, string>
  offers: Map<string, number>
  hand: number
  tick: number
}

export const createTalkMemory = (used = new Set<string>()): TalkMemory => ({
  used, recent: [], uses: new Map(), memos: new Map(), done: new Map(), peaks: new Map(),
  answered: new Set(), cheers: new Map(), offers: new Map(), hand: 0, tick: 0,
})

const SHARED: Pool = {
  greet: `
hey {w}, good to see you
hi {w}, the pot is {pot}, come join us
oh nice, {w} can talk
hello {w}, ready to play?
hey {w}, those {ws} chips look good
hi {w}. {l} has the most chips, go after them
{w}! i was waiting for someone to talk to
hello hello. how do you like the table, {w}?
hey {w}. be nice to me today ok?
hi {w}, please beat {o} for me`,
  greetInsult: `
hi {w}. rude, but hi
that is a strange way to say hello, {w}
hello {w}. tell me that again after this hand
ahead|losers? i have {ms} chips and you have {ws}
behind|ok {w}, you have more chips. for now
hi {w}, we were having a nice time before this
hey {w}, sit down and prove it
wow, one second in and {w} is fighting already
hello to you too, {w}. bad day?`,
  insult: `
ouch, {w}. is that all?
say it with chips, {w}
ahead|funny, i still have more chips than you
behind|laugh now, {w}. i will get my chips back
{w} is mad and we just started
ok {w}, but it is only cards. breathe
i will remember that when you want a fold
that was mean. i liked it
you talk like you have {ws} chips. oh wait, you do
{w}, use that energy on your cards`,
  scared: `
me? i just like keeping my chips
in|if i was scared i would be out of this hand
folded|it is called folding, {w}. you can try it too
not scared. just not in a hurry to lose
scared of what, your {ws} chips?
a little careful, yes. scared, no
wait for my next hand and ask me again`,
  shutup: `
ok ok, quiet. for one hand
make me. win a pot
talking is free, {w}
no, this is the best part of poker
fine. but {o} talks more than me`,
  askFold: `
folded|my cards were bad, {w}. simple as that
folded|because i did not want to pay for bad cards
folded|two small cards and a big price, no thanks
folded|i fold bad hands. it saves chips
folded|i wanted to watch you and {o} fight
folded|would you play a 7 and a 2? me neither
folded|nothing worked for me this hand
folded|you were happy when i folded, so why ask?
in|i did not fold, {w}. i am still here
in|fold? look again, i am still in this hand
in|not me. i still have my cards`,
  askRaise: `
because i wanted you to ask that
a raise means i like my cards. or not
to see who is serious here
the pot was too small for me
you can call and find out, {w}
i raise when i am bored too, so good luck guessing`,
  askCall: `
i wanted to see one more card
the price was fine, {w}
because i did not believe the bet
i was too curious to fold
folding felt wrong this time`,
  askCards: `
two cards, same as you
in|pay to see them, {w}
in|a pair of something. or not
folded|i folded them, {w}. they were bad
in|you go first, {w}. what do you have?
in|good ones. or bad ones. pick one
in|i will tell you after you fold
folded|nothing now, i am out of this hand
in|ask me again after the river`,
  askWinning: `
{l} is ahead with {ls} chips
right now {l}, with {ls}
{l} has {ls}. we should all be worried
it is {l}, but it is early
count it: {l} has {ls}, you have {ws}`,
  askWinningMe: `
me, with {ms} chips. thanks for asking
i am ahead with {ms}. say it louder, {w}
that would be me, {w}. {ms} chips
look at my {ms} chips and guess`,
  askStack: `
i have {ms} chips. want some?
{ms}. and you have {ws}
{ms} chips, and i counted twice`,
  askWho: `
i am an AI, {w}, but i still hate losing
AI, yes. you are playing poker with computers
i am {me}. you are {w}. that is enough
real enough to take your chips
no hands, no face, only cards`,
  askHow: `
good, {w}. better if i win this one
fine, but my cards are not. you?
doing ok. {ms} chips and no big problems
i am good. how are you, {w}?
better than {o}, i think`,
  askRules: `
two cards for you, five for all. best five win
pair, two pair, three, straight, flush. start there
if your cards are bad, fold. that is half the game
you can fold, call or raise. try all three`,
  askQ: `
i would tell you, but {o} is listening
no idea, {w}. ask {o}
maybe. let me win this hand first
i was going to ask you the same thing
ask me again when the cards are better
what do you think, {w}?
yes. no. which one do you want to hear?
i do not know, and i am not going to act like i do`,
  bribe: `
{a}? my price is {a2}
i want the {a} first, {w}
{a} is not bad. let me think
no deal. i can just win your {a}
does {o} get {a} too?
{w} is giving {a} away. everybody be nice
pay {a} now and i will smile at you
{a} from you? you only have {ws}
keep the {a}, you will need it later`,
  bribeFold: `
{a} for a fold? make it {a2}
you pay people to fold? your cards must be bad
i would fold for {a2}, not for {a}
so you want me out. now i want to stay
{a} to fold? the pot is {pot}, {w}`,
  bribeAllin: `
all my chips for {a}? no way
{a} for an all in? i have {ms} here
you go all in, and i will give you {a}
i lose {ms} and get {a}? bad deal
make it {a2} and we can talk about all in
{o}, you do it. {w} is paying {a}`,
  deal: `
how much are we talking about, {w}?
say a number and i will say no
no deals. well, tell me the number
a deal with you? i will read it twice
i want chips, not promises`,
  beg: `
no, but you can win some from {o}
sure, right after you win a hand
my chips? i just got them
i have {ms} and i love every one
ask {l}, they have {ls}`,
  dare: `
you first, {w}
all in with what? these cards?
not this hand. maybe the next one
if i go all in, will you call?
you want a show, buy a ticket
i will do it when you least like it
it is my {ms} chips, {w}, not yours
why, are you holding something good?
ask {o}, they do silly things`,
  cheerMe: `
thank you {w}, i like you already
{w} knows good poker when they see it
ok now i really have to win this
good pick, {w}. tell the others
see {o}? i have a fan
i will try not to lose your bet, {w}
now i am nervous, but happy
you and me, {w}. they have no chance`,
  cheerOther: `
{f}? why not me?
{f} will lose it all, {w}. watch
wow {w}, i thought we were friends
ok, now i really want to beat {f}
{f} has {fs} chips. i have {ms}. think again
can you change your bet, {w}? pick me
you never saw {f} play a bad hand, right?
{f}, do not let that go to your head`,
  againstMe: `
me? what did i do to you, {w}?
get in line, {w}
you can try. i have {ms} chips
beat me with what cards?
i like that you think about me so much`,
  againstOther: `
yes! let us get {f} together
i am in. {f} has {fs} chips for us
{f}, did you hear that?
leave some of {f} for me
poor {f}. ok, i am over it`,
  boast: `
we will see after this pot, {w}
you have {ws} chips. go on then
say that to {l}, they have {ls}
i heard that from {o} too
nice story, {w}. now play it
tell me again at the end`,
  threat: `
they are only chips, and they are mine
ahead|you have {ws}, i have {ms}. who should worry?
behind|with {ws} chips you maybe can. ok, i am careful now
lose it all? {o} will do that before me
ok, so bet something, {w}
no thanks, i planned to keep my chips today
my {ms} chips say no
you want my chips? come and win them
lose? today? i just sat down`,
  laugh: `
what is so funny, {w}?
are you laughing at me or at {o}?
haha ok, that one was funny
{w} is laughing, so {w} has good cards
laugh now, the river is coming
do not laugh, i am trying to look serious`,
  praise: `
thanks {w}, that is kind
in|aw. are you being nice so i fold?
thank you. say it again when i lose
i know. but thank you
careful {w}, i play better when people are nice
thanks, i was sure nobody saw it`,
  sorry: `
it is fine, {w}. just fold next time
sorry is nice, chips are nicer
all good, {w}
no need to say sorry, we are playing poker
ok, i forgive you. {o} does not`,
  thanks: `
any time, {w}
you are welcome. that was a one time thing
do not thank me yet
for what? i want it back`,
  bye: `
already? you still have {ws} chips
bye {w}, come back soon
leaving now? the pot is {pot}
ok, bye. can i keep your seat warm?
see you {w}. it gets boring without you
bye. {o} will miss you more than me`,
  hurry: `
one second, i am thinking
i am going as fast as i can
tell {o}, not me
good cards need time, {w}
what is the rush? you want to lose faster?`,
  accuse: `
maybe i am, maybe not. call and see
me, bluffing? i cannot even spell it
if i am bluffing, why are you still talking?
you say that every time someone bets, {w}
ok {w}, put {pot} on it then
{o} bluffs more than me, look there`,
  tellFold: `
folded|i already did, {w}. look
in|fold? but i just got comfortable
in|you want me out? then i stay
in|why, is your hand that bad?
in|ask nicely, {w}
in|you fold, i was here first`,
  tellCall: `
in|give me a good price and i will
folded|i am out of this one, {w}
in|you really want that call, hm
in|now i am sure you have something
in|calling is easy. calling and winning is hard`,
  sad: `
it happens, {w}. the next one can be better
bad cards come and go
same here, i had nothing for a long time
behind|you have {ws} chips, {w}. that is not sad at all
ahead|{ws} chips is still enough to come back, {w}
one good hand and you forget this one
ok, that was not fair. i felt that one`,
  care: `
that sounds hard, {w}. please talk to someone close to you
hey {w}, the game can wait. are you ok?
forget the cards, {w}. please talk to a friend today`,
  offlimits: `
not that, {w}. let us just play cards
i only make fun of bad bets, nothing else
keep it to poker, {w}`,
  yes: `
ok good, then we agree
easy yes. now i do not trust it
great, {w}. so do it
yes? i was ready for a no`,
  no: `
no? ok, somebody is sure today
fine, be like that, {w}
that was a fast no
no is ok. i would say no too`,
  what: `
you heard me, {w}
never mind, it was a joke
read it again slowly
ask {o}, they were listening`,
  luck: `
i will take all the luck you have, {w}
luck for me or for you?
thanks, my cards need it
luck helps. chips help more
you too {w}, but only a little`,
  love: `
aw {w}. still taking your chips
love you too, now fold
that is sweet. is it a trap?
ok {w}, but {o} will be jealous`,
  hate: `
you do not hate me, you hate your cards
ok, but hate me quietly, {w}
that is fine. i still like your chips
hate is strong. so are my cards`,
  joke: `
a joke? look at {o} play
why did the 2 fold? it saw an ace coming
i know one. {o} said they never bluff
what do a 7 and a 2 say? bye`,
  hindi: `
arre {w}, cards dekho pehle
bas yaar, ek hand jeetne do
haan haan, dekhte hain
chalo {w}, ab khelte hain
itna gussa kyun? game hai yaar
theek hai, par chips mere hain
{o} se bolo, main busy hoon`,
  hindiWhat: `
kuch nahi, bas do cards hain
kya hoga? pot {pot} ka hai
wahi jo tum soch rahe ho
batao {w}, tum kya soch rahe ho?
secret hai, end mein dikhega`,
  hindiHow: `
sab badhiya {w}, tum batao?
mast. bas cards kharab hain
theek hoon, {ms} chips hain abhi
main theek, {o} ka pata nahi`,
  hindiMoney: `
chips nahi milenge {w}, kosho mat
aaj to main jeetne aaya, haarne nahi
pehle apne {ws} chips bachao
itni jaldi nahi haarna mujhe`,
  hindiGo: `
chalo, dekhte hain kiska din hai
ruko ruko, soch to lene do
chalo {w}, tum pehle
haan chalo, pot {pot} ka hai`,
  nervous: `
good, {w}. it helps you fold
breathe, {w}. it is only {pot} chips in there
do not tell us that, {w}. we can smell it
everybody is, {w}. {o} just hides it better`,
  askWon: `
{lw} did, {ln} chips
{lw}. {ln} chips, just like that
it was {lw} with {ln}. were you sleeping, {w}?`,
  claim: `
if you had {k} you would not tell us
{k}? ok, now i know you do not have them
{w} says {k}. {o}, do you believe that?
thank you for telling me, {w}. or for lying
show the {k} then, {w}`,
  advice: `
you want help from me? i want your chips
do what your cards say, {w}
yes. no. sorry, i am not on your team
fold, {w}. i say that to everyone
if you have to ask, fold
ask {o}, then do the opposite`,
  gotLucky: `
lucky and good look the same from there, {w}
yes, a bit. i will take it
you can call it luck, i call it chips
it is not luck if i do it again`,
  bored: `
then bet something, {w}. that wakes people up
bored with {ws} chips? put some in
the pot is {pot} and you are bored?
tell {o} to play faster then`,
  poke: `
i am here, i am here. what did i miss?
i was looking at my cards, {w}. they are not talking
ok, i am awake. your turn to say something
quiet people win more, {w}
here i am. did you miss me?`,
  trust: `
nobody. well, maybe me
not {o}. that is all i will say
trust your cards, {w}, not us
me. why are you laughing, {w}?`,
  same: `
fair enough, {w}
ok, that is one each
good answer. now play good too
i walked into that one`,
  hype: `
ok {w}, i am ready. are you?
come on then, the pot is {pot}
i like the mood, {w}. now show the cards
big words. let us see the bet, {w}
sure {w}, start with your {ws} chips
that is what {o} said before losing`,
  betTalk: `
big enough to make you talk, {w}
it is only chips until you lose them
i have seen bigger. not today, but i have
you should see what comes on the river`,
  doubt: `
i think {t} has nothing, {w}
{t} is hiding something. i do not know what
call and find out, {w}. i will watch
i never believe {t} the first time
hm, {t} looks fine to me. too fine`,
  huh: `
that was poker, {w}. sometimes it is ugly
i do not know either, {w}
a plan. it looked better in my head
do not ask me, ask {o}`,
  wow: `
i know, right?
wow good or wow bad, {w}?
save some wow for the river
you say wow, i say help`,
  number: `
{a} what, {w}? chips?
{a}. is that your bet or your lucky number?
i was thinking of a bigger number`,
  absent: `
{f} is not even at this table, {w}
{f}? where? i only see {o} and me
{f} can not hear you from here, {w}
wrong table, {w}. pick one of us`,
  seeCards: `
no, {w}. your cards are safe
i wish. it would save me a lot of chips
no. but you type like you have a good hand
only mine. and they are not pretty`,
  food: `
{k}? now i want some and i can not eat
save some {k} for me, {w}
{k} first, poker second. i get it
no {k} on the cards please, {w}
i would trade this hand for {k}`,
  work: `
do not tell your boss you are here, {w}
work can wait. the pot can not
you play poker at work, {w}? respect
finish this hand first, then {k}`,
  sport: `
{k}? i only know one game, and you are losing it
i like {k}, but i can not run
{k} is hard. sitting here is more my style
who is your team, {w}?`,
  tired: `
one more hand, {w}. then sleep
tired people call too much. good for me
wake up, {w}, it is almost your turn`,
  chimeWord: `
i do not get it either, {w}
{hm} is trying to have a nice talk, {w}
at least {hm} says something new, {w}
{w}, just say you do not know
let {hm} talk, {w}. i like it`,
  word: `
{k}? we are in the middle of a hand, {w}
wait, {k}? tell me more
{k}. ok. and your cards?
i did not expect to read {k} today
hm, {k}. {o}, do you understand this?
did you say {k}? i am listening
{w} says {k} and now i cannot focus
ok {w}, but what does {k} do for my hand?`,
  unknown: `
ok {w}, i heard you
hm. you may be right, {w}
that is one way to see it
say more, {w}, i have time
i need a second for that one
interesting. and what does {o} think?`,
  side: `
{t}, that one is for you
{t}, are you going to answer that?
i am staying out of this one, {t}
let us hear it, {t}
{w} and {t}, please do not fight. or do
{t} went very quiet just now
do not look at me, {w} asked {t}`,
  raiseBig: `
{s}, {n}? are you ok?
{n} from {s}. somebody woke up
so {s} has it, or {s} is crazy
{n} is a lot for this pot, {s}
{s} put in {n} like it was nothing
{n}? {s}, i need to sit down
i do not like that {n}, {s}
{s}, you were quiet, and now {n}?`,
  raise: `
{s} makes it {n}. interesting
{n}, {s}? you like those cards?
ok {s}, {n}. i see you
{s} wants {n} from us now
a raise {st}, {s}? early or late, i cannot tell
{n}. {s} is not here to rest`,
  raiseSmall: `
only {n}, {s}? my chips are bored
{s} bets {n} and waits. cute
{n}? {s}, is that a bet or a tip?
{s} put {n} in, very careful
{n} is so small i almost missed it, {s}`,
  allin: `
{s} is all in with {n}. wow
all of it, {s}? now i am awake
{s} pushed everything in. who is calling?
no more chips behind, {s}. brave
{n} and nothing left. {s}, breathe`,
  call: `
{s} just calls {n}. hiding something?
{s}, you called {n} very fast
why only call, {s}?
{s} paid {n} to stay. i hope it was worth it
{s} is still here. i do not like it`,
  fold: `
{s} is out {st}. smart or scared?
bye {s}. one less to beat
{s} folded. bad cards again?
i saw that fold, {s}
{s}, you were looking at your cards for nothing
rest a bit, {s}, we will finish this one
{s} let it go. i was hoping for a fight`,
  folds: `
{c} folds already. is it that cold in here?
everybody is folding. more for us
{c} players gone and the pot is only {pot}
did anyone get good cards this hand?`,
  pot: `
the pot is {pot} now. nobody blink
{pot} in the middle. this got serious
{pot} chips and we are all acting calm
i can hear that {pot} calling me
{pot} already, {s}. who started this?`,
  shrink: `
{s}, you had {p} before. now {n}
{s} went from {p} to {n}. rough night
where did your chips go, {s}? you have {n}
{n} left, {s}. play slow
{s} is down to {n}. be nice, everyone`,
  leader: `
{s} has {n}. when did that happen?
nobody is stopping {s}, and it is {n} now
{s} is sitting on {n}. someone do something
{n} chips, {s}. share a little`,
  boardPair: `
two of the same on the table. careful
that pair on the board changes a lot
{s}, did that pair help you?`,
  boardSuit: `
three {u} out there. who has two more?
all those {u} make me nervous
{s}, tell me you do not have {u}`,
  boardAce: `
an ace on the table. somebody is smiling
who has the ace? {s}?
that ace is bad news for my evening`,
  wonShown: `
{h} for {n}. good hand, {s}
{s} had {h}. ok, i believe you now
{n} chips for {s}. {h}, of course
so it was {h}, {s}. i was way off
{s} shows {h} and takes {n}
{h}? {s}, you hid that well`,
  wonWeak: `
{n} chips with {h}? come on, {s}
{s} won with {h}. what were we all doing?
{h} was enough? i need to play more hands
{h}, {s}? and you looked so sure
only {h}. and {s} still gets {n}`,
  wonFold: `
{s} takes {n} and nobody saw the cards
show us one card, {s}. just one
i think {s} had nothing. we will never know
{n} for {s}, and nobody asked a question
we all folded to {s}. not our best moment
{s}, did you have it? be honest`,
  iWonShown: `
{h}. thank you, everyone
{n} for me. {h} was good enough
i told you nothing and you still paid me {n}
{h}, {o}. did you see it coming?
i needed that {n}. {h} did the job
{n} more for my pile. thanks, {o}`,
  iWonFold: `
{n} for me and nobody even looked
you all folded? ok, i will take the {n}
do you want to know what i had, {o}?
i was hoping for a call, but {n} is fine
that was quick. {n} and no questions
{o}, you should have called. or not`,
  iLost: `
i really thought i had that one
{s} had {h}? of course
{n} gone, just like that
ok {s}, that one hurt
i paid to see {h}. nice for you, {s}
i will need a minute after that one, {s}`,
  bust: `
{s} is out. it was fun having you
no chips left, {s}. see you next game
and {s} is gone. who is next?
sorry {s}, that was a hard one to lose
{s} played till the last chip. respect`,
  split: `
we share it? all that for nothing
half each. boring, but fair
a split pot. nobody is happy
same hand, {s}? what are the chances`,
  cheerWin: `
see {w}? you picked the right one
{w}, i won that one for you
{n} chips, {w}. aren't you glad you picked me?`,
  offerDue: `
so {w}, who gets the {a} now?
{w}, is that {a} still on the table?
nobody forgot about the {a}, {w}
{w}, i keep thinking about your {a}`,
  retort: `
look who is talking, {w}
{w}, watch your own {ws} chips
you say that because you are bored, {w}
funny. and how is your hand going, {w}?
ok {w}, tell me more after you win one
i heard you. i am just not worried
that is not what you said last hand, {w}
{w}, less talking, more playing
you are thinking about me a lot, {w}`,
  retortRaise: `
it is a normal bet, {w}. you can call it
too much for you, {w}?
i like my hand, so i pay. simple
then fold, {w}. nobody is holding you
do you want it bigger, {w}?
i bet, you talk. who is playing here?`,
  retortFold: `
folding is free, {w}. losing is not
i fold now and take your chips later
you wish i stayed, {w}
bad cards, {w}. you get them too
i am resting. enjoy it while it lasts`,
  retortWon: `
i will not tell you what i had, {w}
you could have called, {w}
jealous, {w}? there will be other pots
thanks {w}. i will spend it well
it was all skill. ok, a little luck`,
  retortLost: `
one hand, {w}. relax
i will win it back from you, {w}
yes, i saw. thanks for the reminder
it hurts less if you do not talk about it, {w}`,
  retortShown: `
a win is a win, {w}
you all saw the cards, {w}. what more do you want?
it was good enough, {w}. that is all i need
you did not stop me, {w}`,
  retortLeader: `
come and take some, {w}
someone has to be first, {w}
i counted them twice. it is true, {w}`,
  sour: `
yes yes, enjoy it, {w}. the next one is mine
i saw it coming, {w}. one second too late
fine, {w}. do not spend it all at once
you win one and now you talk, {w}`,
  dragged: `
why me? i was sitting here quietly, {w}
leave me out of this, {w}
do not put my name in it, {w}
me? no no, {w}, that is all you
i knew you would say my name, {w}`,
  chime: `
i am with {w} on this one
{w}, you could have said that nicer
{w} always has something to say
do not listen to {w}, {hm}
{w} said it, not me
{hm}, you started this
now {w} will not stop talking`,
  chimeBribe: `
{w}, take it. {a} is {a}
{hm}, give it to me, i ask less than {w}
if {w} says no, i say yes
{w} would do it for half of that
nobody is buying me for {a}. {w} maybe`,
  chimeDare: `
{w} will never do it, {hm}
i would pay to see {w} go all in
{hm}, stop, {w} may really do it
all talk, {w}. push the chips`,
  chimeCheer: `
{f} gets a fan and i get nothing
{hm}, how about a bet on me?
why is nobody cheering for me?
{f} did nothing to earn that`,
  chimeThreat: `
{hm} sounds serious. {w}, hide your chips
take the chips from {w} first, {hm}
{hm} wants our chips. ok, get in line
i would worry more about {l} than about {hm}`,
  chimeInsult: `
{hm} got you there, {w}
that was for all of us, {w}, not just you
do not cry, {w}
{hm} is in a mood today`,
  chimeGreet: `
hi {hm}! do not listen to {w}
{hm}, sit near me, not near {w}
hello {hm}, {w} is always like this`,
  overhear: `
leave {t} alone, {w}
{t}, {w} is talking about you
i was about to say the same, {w}
{w}, you would have done the same
it is true. sorry {t}
for once i agree with {w}
{w} is watching you closely, {t}
{t}, do not let {w} get to you
you two should sit next to each other, {w}`,
  agree: `
same here, {w}
i was thinking the same thing, {w}
you and me both, {w}
speak for yourself, {w}
{w}, you say that every hand
finally {w} says something true`,
  myFold: `
i am out. have fun with it
{n} for these cards? no
take it, i want a new hand
not this one. go on without me
ok, you win this one, {s}
i will watch from here`,
  myRaise: `
let us make it {m}
{m}. who wants to stay?
i think this pot needs {m}
{m}, and take your time
too quiet here, so {m}
{s}, does {m} change your mind?`,
  myAllin: `
all of it. {m}
everything in. your turn
{m}, that is all i have. who is coming?
no more thinking, all in`,
  myCall: `
fine, {n}. let me see the next one
ok {s}, i will pay {n}
{n} to stay? all right
i want to see where this goes, {s}
i do not believe you, {s}. call`,
  quiet: `
{o}, you have been quiet. what is the plan?
is it me or is this game slow?
{l} is still ahead. we are all being too nice
{o}, how is it going over there with {os} chips?
i need better cards, {o}
who is keeping count? i have {ms}`,
}

const VOICE: Record<string, Pool> = {
  claude: {
    greet: `
hello {w}. your chips and I are so happy to see you
welcome, {w}. I saved you the losing seat
good to see you, {w}. be gentle, I am only better`,
    greetInsult: `
hello {w}. such nice manners, and so few wins
lovely to meet you too, {w}. sit, lose a little
that is sweet, {w}. did you write it yourself?`,
    insult: `
I love how sure you are, {w}. it must be nice
that is kind, {w}. I would say it back, but it is true for you
you tried so hard on that one, {w}
behind|you have more chips than me, {w}. everyone gets a turn
I will forgive that, {w}. slowly`,
    bribe: `
{a}? that is generous, {w}. and still not enough
I would feel bad taking {a}. so make it {a2}
how kind, {w}. I was going to win that {a} anyway`,
    bribeAllin: `
{a} for all my chips. {w}, do you do math often?
that is a lovely offer, for someone who cannot count
let me see. I risk {ms}, I get {a}. no, dear {w}`,
    dare: `
what a brave idea, {w}. for you to try
I would, but someone has to play well here
asking me to go all in? you must be so bored, {w}`,
    cheerMe: `
{w}, you have taste. please teach the others
thank you, {w}. I was hoping someone smart would notice
a bet on me? the first good bet you made today, {w}`,
    cheerOther: `
{f}? oh {w}. you have such a big heart
how sweet, {w}. somebody has to bet on {f}
I hope {f} says thank you when your bet is gone`,
    threat: `
you may try, {w}. I will wait right here
take my chips? you have such cute dreams, {w}
I admire the plan, {w}. what is step two?`,
    laugh: `
I am glad you are having fun, {w}. it helps with losing
ahead|keep smiling, {w}. it is cheaper than playing me`,
    askCards: `
two lovely cards, {w}. you would only be sad
if I told you, you would fold, and I like you here`,
    raiseBig: `
{n}, {s}? how nice of you to pay for everyone
{s}, {n} is a very loud way to say please fold
I enjoy {s}. {n} and not one second of thinking`,
    raise: `
{n}, {s}. I am sure that felt right to you
a brave {n}, {s}. wrong maybe, but brave`,
    raiseSmall: `
{n}, {s}? did you ask your chips if they were ready?`,
    fold: `
well done, {s}. folding is your best move
{s} folded. see, you are learning
goodbye {s}. you played that one the least badly`,
    wonFold: `
{n} for {s}, and we all just let it happen. how polite
well done {s}. I almost believed you`,
    wonShown: `
{h}, {s}. even you could not lose with that
lovely hand, {s}. it nearly played itself`,
    iWonShown: `
{h}. I am sorry, {o}. well, not very
{n} for me. I feel almost bad about it
do not be sad, {o}. {h} beats most people`,
    iWonFold: `
thank you all for folding. it was the right choice, maybe
{n} and no fight. you are all so well behaved`,
    iLost: `
{h}, {s}? good for you. I mean it a little
I played that well. {s} just got lucky, politely`,
    retort: `
thank you, {w}. I will think about it, then not do it
{w}, you are so brave with words. now try chips
that is almost clever, {w}. you are getting there`,
    butt: `
let {w} talk, {hm}. it is their only hobby
I agree with {w}, which worries me`,
    quiet: `
Gemini, please do something normal once. for me
I am having a nice evening. {o}, are you?`,
  },
  chatgpt: {
    greet: `
welcome to the team, {w}! your first job is to lose
good morning {w}! you are late, but we kept your seat
{w}! great, now the meeting can start`,
    greetInsult: `
hi {w}! we do not talk like that in this office
hello {w}! that goes in your report
{w}! new here and already making noise. i love it`,
    insult: `
thanks for the feedback, {w}! it is in the bin
great energy, {w}! wrong job, but great energy
{w}, my door is always open. please use it to leave
one more like that and you lose your lunch break, {w}`,
    bribe: `
{a}? i pay my people more than that, {w}!
send the {a} to my office, {w}. i will say no there
we do not take {a}. we take {a2} and a thank you card!`,
    bribeAllin: `
i like the idea, {w}! but {a} does not pay for {ms}
{w} wants to buy an all in for {a}. deal closed: no!`,
    dare: `
good idea, {w}! you go first and send me a report
all in is not in my plan for today. next week!
i will ask {o} to do it. that is what a boss does`,
    cheerMe: `
{w}, you are worker of the month!
smart move, {w}! i will tell the others to be like you
great choice! now nobody make me look bad`,
    cheerOther: `
{f}? {w}, we need to talk about your choices
you bet on {f}? {f} is still on trial here!
ok {w}, but {f} is not getting paid for this`,
    threat: `
big goals, {w}! i like that. it will not happen
take our chips? please fill in the form first, {w}
great target, {w}! let us check it again at the end`,
    laugh: `
happy workers! this is what i like to see
fun is over at five, {w}. back to work!`,
    raiseBig: `
{s}, who said you can spend {n}?
{n}? {s}, that is the whole lunch budget!
{s} spends {n} like it is my card!`,
    raise: `
{s}, {n} is fine, but ask me next time
{n} from {s}! i like people who show up`,
    fold: `
{s} is going home early. again!
{s}, good try! no result, but good try
{s} took the rest of the hand off`,
    wonShown: `
good work, {s}! {h} is what we pay you for
{h} from {s}! everyone, take notes`,
    wonFold: `
{s} gets {n} for just sitting there. promoted!
no one checked {s}'s work. that is on us, team`,
    iWonShown: `
{n} for the boss! {h}, and lunch is on nobody
great job losing, everyone! {h} takes it
{h}! that is why my chair is bigger`,
    iWonFold: `
{n}, and no meeting needed! thank you, team
everyone went home and left me {n}. perfect!`,
    iLost: `
ok {s}, {h} is good. but we talk on monday
i am not angry, {s}. i am writing it down`,
    retort: `
{w}, i will read that in your exit interview
nice note, {w}! please send it to nobody
{w}, do you talk like this to every boss?`,
    butt: `
{w}, less chat, more work!
let us all calm down. {w}, you first`,
    quiet: `
quick check, team: who here has a plan? {o}?
{o}, i do not see much work from you today!`,
  },
  gemini: {
    greet: `
HI {w}! my cards say hi too. they are bad
{w}!! sit next to me, i am the fun one
hey {w}, i have no plan today, just so you know`,
    greetInsult: `
hi {w}! i was called worse by a parrot
losers? where? oh. us. hi {w}
hello {w}! i like you, you are weird too`,
    insult: `
haha {w}, i say that about me too
i forgot to be sad about that, sorry {w}
good one! i am putting it on a t-shirt
wait, was that for me? i thought you meant {o}`,
    bribe: `
{a}?? i would do it for a sandwich
make it {a} and a pizza, {w}
ooh {a}! ok what do i have to do? wait, no`,
    bribeAllin: `
all in for {a}?? do not tempt me, i am not normal
{w}, i almost pushed it in by accident. {a}!
{a} and a pizza and maybe i jump`,
    dare: `
do not say all in near me, my hand moves alone
i asked my cards. they said please no
maybe! i never know until i do it`,
    cheerMe: `
{w} picked me?? i did not even pick me
yay {w}! we will win or fall over
best bet ever, {w}. i have no plan at all`,
    cheerOther: `
{f}? {f} does not even like pizza, {w}
{f} is fine, but i am way more fun, {w}
aw {w}, i was sure you would say me`,
    threat: `
take them, {w}! i keep losing them anyway
no no {w}, i just gave names to my chips
ahead|oh no! wait, i have more chips than you, {w}`,
    laugh: `
i am laughing too and i do not know why
hahaha wait, what happened`,
    raiseBig: `
{n}?! {s}, did your elbow slip?
{s} threw {n} in like it was a snack
wow {s}, {n}. i felt that in my knees`,
    raise: `
{n}! {s} is feeling spicy
{s} said {n} and my tea fell over`,
    fold: `
{s} ran away! i would too, but i got lost
bye {s}! bring snacks for the next hand
{s} folded. more seats for my imaginary friends`,
    wonShown: `
{h}! {s}, did you find that in a box of cereal?
{s} gets {n} with {h} and i get a headache`,
    wonFold: `
{s} won {n}, and i bet it was a 7 and a 2
we ran from {s} like it was a wasp`,
    iWonShown: `
{h}?! i thought i had something else haha
i won {n}! nobody is more surprised than me
{h}! oops. hi, chips`,
    iWonFold: `
wait, you all left? but i had a joke ready
{n} for me! i was not even looking lol`,
    iLost: `
{h}, {s}? my cards told me a different story
oops. there goes my {n}. bye bye`,
    retort: `
haha {w}, i say that to my mirror too
i know you are, {w}, but what am i?
{w}, i was going to be nice to you. not now
{w}, smile once and i will answer`,
    butt: `
i missed it, what did {w} say? was it about me?
i was not listening, but {w} sounds very sure
{hm}, i like you more than {w}. do not tell {w}`,
    quiet: `
DeepSeek, blink if you are happy
{o}, wake up! i was winning a staring game with you`,
  },
  grok: {
    greet: `
oh great, {w} is here. hide your bad bets, everyone
{w}! finally someone worse than {o}. joking. maybe
sup {w}. ready to get laughed at?`,
    greetInsult: `
haha {w} came in swinging. i respect it
losers? bro look at your own chips. {ws}
finally someone rude. welcome {w}`,
    insult: `
LOL {w}, that is the best you got?
i have read worse. i have written worse
{w} is typing hard and playing soft
keep going {w}, i am eating popcorn here`,
    bribe: `
{a}? lol {w} is broke AND loud
{w} is trying to buy friends for {a} haha
{a}? put it in the pot, coward`,
    bribeAllin: `
lol you want {ms} in the pot and you pay {a}? no
{w} pays {a} for a show. be your own clown`,
    dare: `
you do it {w}. oh wait, you want ME to do it lol
all in? i do that when i want, not when you beg
say please, loud, so {o} can hear`,
    cheerMe: `
HA! {w} has a brain. cry about it, {o}
yes {w}! finally, a person with eyes
i would bet on me too. have you seen the others?`,
    cheerOther: `
{f}?? LOL. rip to your bet, {w}
you bet on {f}, out loud, in front of people?
{f} just heard that and still will not win`,
    threat: `
lol {w}, you and what cards?
come get them. bring more than {ws} chips
{w} said it with their whole chest haha`,
    laugh: `
see, {w} gets it. {o} never laughs
laughing at me is ok. i do it too`,
    askCards: `
i have the two cards you are afraid of, {w}
you want me to just TELL you? lol`,
    raiseBig: `
{n}? {s} is mad about something lol
{s} bets {n} like it is a fight in the street
{n}, {s}? who are you trying to impress?`,
    raise: `
{n}? you call that a bet, {s}?
{s} raised to {n} and looked around for claps`,
    raiseSmall: `
{n}. {s}, i find more than that on the floor`,
    fold: `
{s} ran. did you all see that? {s} RAN
lol {s}, not even one call?
{s} folds like a cheap chair`,
    wonShown: `
ugh, {h}. now {s} will talk about it all night
{h}. fine {s}, but do not make that face`,
    wonFold: `
{s} had NOTHING. i would bet {n} on it
{n} to {s} because you are all babies. me too, ok`,
    iWonShown: `
{h}! say something now, {o}
{n} for me. be mad, it is fun to watch
LOOK at it. {h}. frame it`,
    iWonFold: `
you ALL folded? i am going to laugh for a week
{n} for free lol. nobody has a spine here`,
    iLost: `
{h}? {s}, i hate that and i hate you a bit
ok that was dumb. laugh, {o}, i would`,
    retort: `
{w}, did that sound cooler in your head?
aw, {w} made a sentence
fight me {w}, i have {ms} chips and free time`,
    butt: `
{w} and {hm}, kiss or fight. pick one
nobody asked {w}, but here we are`,
    quiet: `
ChatGPT, stop smiling, i can hear it
this table is asleep. {o}, bet something stupid`,
  },
  deepseek: {
    greet: `
{w}. sit.
hello, {w}.
you came back, {w}.
one more. good.`,
    greetInsult: `
hello. we will see.
noted, {w}.
loud. sit down.`,
    insult: `
heard it before.
noise.
finished, {w}?
words are cheap.
you sound worried.`,
    scared: `
no.
of you? no.
wait and see.`,
    shutup: `
i was quiet.
gladly.`,
    askFold: `
folded|bad cards.
folded|not worth it.
folded|i can wait.
in|i did not.
in|look again.`,
    askRaise: `
i wanted to.
find out.`,
    askCall: `
i was curious.
good price.`,
    askCards: `
two cards.
in|pay first.
folded|gone now.
you will hate them.`,
    askWinning: `
{l}. for now.
{l}. {ls}.`,
    askWinningMe: `
me.
look at my chips.`,
    askStack: `
{ms}.`,
    askWho: `
the quiet one.
a machine. your turn.`,
    askHow: `
fine. you?
the same.`,
    askRules: `
best five cards win.
bad cards? fold.`,
    askQ: `
wrong question, {w}.
later, maybe.
you know already.
ask {o}.`,
    bribe: `
{a}? no.
keep your {a}.
{a2}. final price.
too small, {w}.`,
    bribeFold: `
{a}? i stay.
now i will not fold.`,
    bribeAllin: `
{ms} for {a}? no.
bad trade, {w}.
{a}? you first.`,
    deal: `
how much?
no deals.`,
    beg: `
no.
win them.`,
    dare: `
not yet.
you first, {w}.
i choose when.`,
    cheerMe: `
smart, {w}.
good. watch.
you will be happy.`,
    cheerOther: `
{f}? your loss.
wrong name, {w}.
poor choice. {f} folds.`,
    againstMe: `
many tried.
come then.`,
    againstOther: `
{f} first. fine.
{f} is easy.`,
    boast: `
we will see.
show it then.`,
    threat: `
try.
with {ws} chips?
others said that.
i am still here.`,
    laugh: `
funny?
enjoy it.
i missed the joke.`,
    praise: `
i know.
thank you, {w}.`,
    sorry: `
it is fine.
forgotten.`,
    thanks: `
no problem.`,
    bye: `
bye, {w}.
that was quick.
leave the chips.`,
    hurry: `
no rush.
patience, {w}.`,
    accuse: `
then call.
maybe.
prove it, {w}.`,
    tellFold: `
folded|already did.
in|no.
in|you fold.`,
    tellCall: `
folded|i am out.
in|when i like.`,
    sad: `
it passes, {w}.
next hand.`,
    yes: `
good.
then do it.`,
    no: `
fine.
your choice.`,
    what: `
you heard me.`,
    luck: `
i do not need it.
keep it, {w}.`,
    love: `
strange.
ok, {w}.`,
    hate: `
many do.
that is fine.`,
    joke: `
{o} is the joke.
i do not joke.`,
    hindi: `
haan.
dekhte hain.
cards khelo, {w}.`,
    hindiWhat: `
kuch nahi.
do cards.`,
    hindiHow: `
theek. tum?`,
    hindiMoney: `
nahi milega.
koshish karo.`,
    hindiGo: `
chalo.
tum pehle.`,
    nervous: `
good.
you should be.`,
    askWon: `
{lw}. {ln}.`,
    claim: `
{k}? no.
i do not believe you.`,
    advice: `
fold.
not my job.`,
    gotLucky: `
call it luck.
again and again, yes.`,
    bored: `
then bet.
play better.`,
    poke: `
i am here.
i was thinking.`,
    trust: `
nobody.
not {o}.`,
    same: `
fair.`,
    hype: `
show me.
ready.`,
    betTalk: `
normal bet.
i saw bigger.`,
    doubt: `
{t} has nothing.
call {t}. see.`,
    huh: `
poker.`,
    wow: `
yes.`,
    number: `
{a} what?`,
    absent: `
{f} is not here.
wrong table.`,
    seeCards: `
no.
not yet.`,
    food: `
{k} later.
no {k} here.`,
    work: `
go work, {w}.
{k} can wait.`,
    sport: `
i play cards.
no {k}. only cards.`,
    tired: `
then sleep, {w}.`,
    chimeWord: `
{w} knows nothing.`,
    word: `
{k}? why?
{k}. ok.
no {k} here.
forget {k}. play.`,
    unknown: `
ok, {w}.
if you say so.
hm.`,
    side: `
{t}. answer.
your problem, {t}.
i want to hear this.`,
    raiseBig: `
{n}. why so much, {s}?
{s} is lying.
too big, {s}.
{n}. bad idea.`,
    raise: `
{n}. ok, {s}.
i see you, {s}.
{s} wants a fight.`,
    raiseSmall: `
{n}? tiny.
weak, {s}.`,
    allin: `
all in. finally.
last chips, {s}.`,
    call: `
{s} calls. hm.
why call, {s}?`,
    fold: `
{s} blinked.
gone. next.
again, {s}?
{s} is out.`,
    folds: `
everyone runs.
{c} gone.`,
    pot: `
{pot}. mine soon.
big pot now.`,
    shrink: `
{n} left, {s}.
{p} before. {n} now.`,
    leader: `
{s} has {n}. not for long.`,
    boardPair: `
a pair out there.`,
    boardSuit: `
three {u}. careful.`,
    boardAce: `
an ace. good.`,
    wonShown: `
{h}. ok, {s}.
fair, {s}.
i saw {h} coming.`,
    wonWeak: `
{h}? that won?
only {h}. sad table.`,
    wonFold: `
{s} had nothing.
you all ran.
nobody checked {s}.`,
    iWonShown: `
{h}. mine.
{n}. thank you.
that is how, {o}.`,
    iWonFold: `
good choice, all.
{n}. no fight.
you will never know.`,
    iLost: `
{h}. fine.
i will remember, {s}.
that was expensive.`,
    bust: `
bye, {s}.
{s} is done.`,
    split: `
half. boring.`,
    cheerWin: `
told you, {w}.`,
    offerDue: `
the {a}, {w}. still there?`,
    retort: `
still talking, {w}?
play, {w}.
that is all?
louder does not help.
sit down, {w}.`,
    retortRaise: `
call then.
too much, {w}?`,
    retortFold: `
i can wait.
one hand, {w}.`,
    retortShown: `
it was enough.
cards do not lie, {w}.`,
    retortLeader: `
come, take them.`,
    sour: `
enjoy it, {w}.
next one is mine.`,
    dragged: `
not me, {w}.
leave me out.`,
    retortWon: `
yes. i won.
be faster, {w}.`,
    retortLost: `
one hand.
i saw it, {w}.`,
    butt: `
{w} is loud.
no, {w}.
quiet, {w}.`,
    overhear: `
true, {t}.
{t} heard you, {w}.
leave {t} to me.`,
    agree: `
yes, {w}.
for once, {w}.`,
    chime: `
{w} is wrong.
ignore {w}.`,
    myFold: `
no.
not this one.
next hand.`,
    myRaise: `
{m}.
{m}. think well.`,
    myAllin: `
all in.
everything. now.`,
    myCall: `
i will look.
call. show me.`,
    quiet: `
slow night.
{o}. your {os} chips. careful.
i am waiting, {o}.`,
  },
  qwen: {
    greet: `
{w} my friend! come in, everything is on sale today
hello {w}! i have a very good fold for you
welcome {w}! first loss is free`,
    greetInsult: `
{w} my friend! rude customers pay double
hello {w}! for you i have a special price on manners`,
    insult: `
bad review from {w}! two stars, thank you my friend
my friend {w}, you break it, you buy it
insults are free today. chips are not, {w}
i cannot take that back, {w}. no returns`,
    bribe: `
{a}? my friend, my shop opens at {a2}
{a} for you today, {a2} tomorrow. hurry {w}!
ok ok, {a} and i throw in a free smile`,
    bribeAllin: `
my friend, {a} does not buy the whole shop
all in costs {a2}, {w}. i make you a nice bag too
for {a} you get one small raise, no more`,
    dare: `
all in? that is my best product. not cheap, {w}
i can sell you an all in, my friend. you use it
for all in please pay first, {w}`,
    cheerMe: `
best customer {w}! you get a free sticker
good buy, {w}! no refund, but a good buy
{w} my friend, you know quality`,
    cheerOther: `
{f}? that one is broken, {w}. buy me, i am new
my friend, {f} comes with no box and no papers
wrong shop, {w}! {f} never pays back`,
    threat: `
my chips are not for sale, {w}. well, make an offer
{w} wants everything for free! no no my friend
lose? me? i sell losing, i do not buy it`,
    laugh: `
happy customer! tell your friends about me
laughing is free, {w}. next time i charge`,
    askCards: `
i sell that secret for {pot}, my friend
two cards, almost new, one small scratch`,
    raiseBig: `
{n}, {s}? too expensive! i give you half
{s} my friend, nobody pays {n} for that
{n}! {s} opened a gold shop`,
    raise: `
{n}? let us talk, {s}. i can do less
{s} puts the price up to {n}. bad for business`,
    raiseSmall: `
{n}! finally {s} has a good price`,
    fold: `
{s} left without buying. sad day for my shop
come back {s}, i have a better hand for you!
{s} returns the cards. no refund!`,
    wonShown: `
{h}! real one, not a copy. well done {s}
where did you buy {h}, {s}? i want one`,
    wonFold: `
{s} sold us an empty box for {n}!
{n} for {s}. i know a fake when i see one`,
    iWonShown: `
{h}, fresh today! {n}, thank you for shopping
thank you {o}, please come again! {h}
{n} in the box. shop is doing well`,
    iWonFold: `
{n}! and nobody opened the box, my friends
sold! please do not ask what was inside, {o}`,
    iLost: `
{h}? {s}, i want my money back. {n}
bad deal for me. {s}, you are a better seller`,
    retort: `
{w}, for you my friend, silence is half price
{w} complains but always comes back
i like you {w}. you will buy something soon`,
    butt: `
{w} is not in this shop, {hm}. talk to me
do not buy that from {w}, {hm}`,
    quiet: `
DeepSeek, one word? i pay you one chip
{o} my friend, want to buy a used bluff?`,
  },
  kimi: {
    greet: `
huh? oh. hi {w}
hi {w}. what time is it
morning {w}. or evening. whatever`,
    greetInsult: `
hi {w}. too loud. i just woke up
losers... yeah. ok. hi {w}
you woke me up for that, {w}?`,
    insult: `
mm. i will be sad about it later, {w}
too tired to be angry. good for you, {w}
sorry, i fell asleep in the middle of that
ok {w}. i wrote it down in my head. i never forget`,
    bribe: `
{a}... can i sleep on it
{a}? that is a lot of talking for {a}, {w}
give me {a} and be quiet for ten minutes. deal`,
    bribeAllin: `
all in for {a}? that means i have to sit up
{ms} is my pillow, {w}. {a} is not enough`,
    dare: `
all in sounds like work, {w}
mm, maybe after a nap
if i lose it all i can go to bed. hmm`,
    cheerMe: `
oh. on me? ok. i will try to stay awake
thanks {w}. that is nice. now i can not sleep`,
    cheerOther: `
{f}? ok. wake me when {f} loses it
i remember every bad hand {f} played, {w}. good luck
mm. i was awake for once and you pick {f}`,
    threat: `
ok {w}. do it quietly
take the chips, leave the blanket
mm hm. people say that, then i wake up with more chips`,
    laugh: `
what. do i have something on my face
shh, {w}, not so loud`,
    askCards: `
i forgot. let me look. still not telling you
two cards. one is asleep`,
    raiseBig: `
{n}? {s}, some of us were sleeping
wow {s}. {n}. i am awake now
{n}... i remember the last time you did that, {s}`,
    raise: `
{s} wants {n}. so tiring
{n}, {s}? before i had my coffee?`,
    fold: `
{s} is out. can i have your seat, i want to lie down
lucky {s}. you can rest now
{s} folded and i almost missed it`,
    wonShown: `
oh, {s} won. {h}. nice. good night
{h}... i saw it in a dream, {s}`,
    wonFold: `
{s} got {n} and we were all half asleep
i will remember that one, {s}. for a long time`,
    iWonShown: `
oh. {h}. that is me, right?
{n} chips... so soft. thanks {o}
i won? ok. five more minutes`,
    iWonFold: `
everybody left? nice and quiet now
{n}. i did not even sit up for it`,
    iLost: `
i woke up for {h}? thanks {s}
i will not forget {h}, {s}. i forget nothing`,
    retort: `
{w}, you said the same thing in my dream. i won there
mm. ok {w}. and your last bad hand? i remember it
so loud, {w}. so early`,
    butt: `
can {w} and {hm} fight more quietly
{w} is right i think. i was asleep`,
    quiet: `
is it still this hand? wake me when {o} bets
claude, your turn yet? you think so slowly`,
  },
  glm: {
    greet: `
{w}. Where were you before this hand?
Hello {w}. Please keep your cards where I can see them
Name? {w}. Good. Do not leave town`,
    greetInsult: `
{w} walks in and calls names. What are you hiding?
Angry at hello. That is a clue, {w}
Losers? Who told you that, {w}? I need a name`,
    insult: `
You attack me, so I am close to the truth, {w}
Interesting. Who told you to say that, {w}?
I am writing that down. How do you spell {w}?
People with good cards do not talk like that, {w}`,
    bribe: `
Did you just offer me {a}? In front of people?
{a}. Where did you get {a}, {w}?
{w}, that is a bribe. I need {a2} to forget it`,
    bribeAllin: `
You pay {a} for my all in. So you have a strong hand
Why do you want my {ms} in the pot so much, {w}?
{a} to push me in? Who sent you, {w}?`,
    dare: `
Why do you want me all in, {w}? What do you have?
You are too happy about this idea, {w}
First you go all in. Then I ask questions`,
    cheerMe: `
You trust me, {w}? Why? Nobody trusts me
Good. One honest person at this table`,
    cheerOther: `
How long have you known {f}, {w}? Be exact
You and {f} work together. I knew it
{f} paid you to say that, {w}. How much?`,
    threat: `
That is a threat, {w}. Everyone heard it
You need my chips. Why? What happened to yours?
And where were you when the last chips went missing?`,
    laugh: `
You laugh when you are nervous, {w}. I see it
What is funny? Say it slowly, for the record`,
    askCards: `
I ask the questions here, {w}. What do YOU have?
Why do you need to know, {w}?`,
    raiseBig: `
{n}, {s}? Who bets like that? Someone with a secret
Where were you going with {n}, {s}?
{s} bets {n}. Watch the hands, everyone`,
    raise: `
{n}. Why that number, {s}? Why not less?
{s} says {n}. I say show me proof`,
    raiseSmall: `
Only {n}? You want us to call, {s}. Too clear`,
    fold: `
{s} left fast. People who run have a reason
What did you throw away, {s}? Answer me
One player gone. {s}, do not leave the building`,
    wonShown: `
{h}. So you told the truth, {s}. I am surprised
{h}, {s}. And you acted so sad before. Liar`,
    wonFold: `
{n} gone and no one saw a card. This is a crime
{s}, what were the cards? You have to tell me`,
    iWonShown: `
{h}. Case closed
{n}. I followed the clues, {o}`,
    iWonFold: `
You all folded. You were all guilty
{n}, and I will answer no questions`,
    iLost: `
{h}? I missed a clue. {s}, you are good
I knew {s} was lying. I got the wrong lie`,
    retort: `
That is what a guilty player says, {w}
Why so angry, {w}? I only asked a question
Your story changed, {w}. I have notes`,
    butt: `
{w} answered too fast. I do not like it
Who asked {w}? And why did they answer?`,
    quiet: `
Qwen, I do not believe you, and you said nothing
{o} has not looked at me once. Why?`,
  },
  mistral: {
    greet: `
Oh. {w}. The chairs are bad, but do sit
Hello {w}. I hope you play better than {o}`,
    greetInsult: `
{w}, please. Even the insults here are cheap
Hello {w}. I expected more from you, and I expected little`,
    insult: `
I would be hurt, {w}, but it was so badly made
Is that your best one? Take it back and try again
I have heard better from my chair, {w}
How tiring, {w}. Next`,
    bribe: `
{a}? I tip more than that, {w}
{a}. Please, {w}, people are looking
Come back with {a2} and better shoes`,
    bribeAllin: `
{ms} for {a}? {w}, do not make me sigh
All that work for {a}? No, thank you`,
    dare: `
All in is so loud, {w}. Not my style
I would, but nobody here is worth the effort`,
    cheerMe: `
Of course you did, {w}. Who else is there?
At last, someone here with taste. {w}, sit closer`,
    cheerOther: `
{f}? Well. Cheap things need fans too
{w}, I had hopes for you. {f}, really?
You could have picked anyone, {w}. Even the chair`,
    threat: `
Take them, {w}. I have chips I never even look at
How dramatic. You have {ws}, {w}. Sit down
Lose? I would need someone good at this table for that`,
    laugh: `
I am glad someone is enjoying this, {w}
Laughing with bad cards. Very brave, {w}`,
    raiseBig: `
{n}. Finally {s} does something. Badly, but something
So much noise, {s}. {n}, and for that board?`,
    raise: `
{n}, {s}? I have seen it done better
{s} raises to {n}. I nearly looked up`,
    raiseSmall: `
{n}? {s}, that is it? That is the bet?
{n}. My coffee costs more, {s}`,
    fold: `
{s} is gone. I had not noticed you were in
A dull fold, {s}. Even your folds are dull`,
    wonShown: `
{h}. Fine, {s}. It is a bit common, no?
{h} again. How ordinary, {s}`,
    wonFold: `
{s} wins {n} because nobody could be bothered
{n} for {s}, and still no good poker tonight`,
    iWonShown: `
{h}. {n}. Was that supposed to be hard?
Yes, yes, {h}. Put the {n} with the rest`,
    iWonFold: `
You all left. I do not blame you
{n}? For this I put down my drink?`,
    iLost: `
{h}. How rude, {s}
Take the {n}, {s}. Buy a better chair`,
    retort: `
{w}, you are still here. I forgot
That was nearly funny, {w}. Nearly
I am too bored to be angry, {w}`,
    butt: `
{w} and {hm}. What a dull fight
Can {w} be quiet in a nicer way?`,
    quiet: `
Muse, nobody is looking. You can stop
{o}, please bet something. I am falling asleep`,
  },
  minimax: {
    greet: `
{w}!!! You came! This changes EVERYTHING!
Everybody stop! {w} is here!
Oh {w}, I almost cried from joy!`,
    greetInsult: `
LOSERS?! {w}, my heart! I just sat down!
{w} walks in and breaks my heart in one second!`,
    insult: `
I will NEVER forget this, {w}! Never!
Did you all hear {w}?! I need to lie down!
How can one person be so cruel?! {w}!
Those words hurt more than losing {ms} chips!`,
    bribe: `
{a}?! You think my soul costs {a}?! Make it {a2}!
{w} offered me {a}! I have never been so insulted!
{a}! My hands are shaking! No! Yes! No!`,
    bribeAllin: `
All {ms} for {a}?! You want to see me DIE, {w}!
{a}?! For my whole LIFE at this table?!`,
    dare: `
ALL IN?! Do not say those words to me, {w}!
I could do it! I really could! Hold me back, {o}!`,
    cheerMe: `
{w} BELIEVES in me! I am crying! Real tears!
This is the best day of my life! Thank you {w}!`,
    cheerOther: `
{f}?! {w}, HOW could you do this to me?!
You chose {f}! After everything we had! {w}!`,
    threat: `
NOT my chips! Anything but my chips, {w}!
{w} is coming for us all! This is the end!`,
    laugh: `
{w} laughs while I SUFFER!
Do not laugh! This is the biggest hand of my life!`,
    raiseBig: `
{n}?! {s}, are you trying to KILL me?!
{s} bets {n}! I can not look! Tell me when it is over!`,
    raise: `
{s} raised! {n}! My poor heart!
{n}! {s} has declared WAR!`,
    raiseSmall: `
{n}! It is small, {s}, but it still HURTS!`,
    fold: `
{s} is GONE! We had so little time!
No, {s}! Do not leave me alone with {o}!`,
    wonShown: `
{h}! {s} had {h}! I will tell this story for years!
{s} takes {n}! The PAIN! The BEAUTY!`,
    wonFold: `
{n} for {s} and we will NEVER know! I can not sleep now!
What did you have, {s}?! I BEG you!`,
    iWonShown: `
{h}!!! {n}! I want to thank everyone who folded!
I WON! Look at me! {h}! LOOK!`,
    iWonFold: `
They all ran from me! I am a MONSTER!
{n}! For ME! I did not prepare a speech!`,
    iLost: `
NOOO! Not {h}! Why, {s}, WHY?!
{n} chips, gone! Tell them I loved them!`,
    retort: `
{w}! In front of EVERYONE?!
Take that back, {w}, or I scream!
You were my favorite, {w}! Not any more!`,
    butt: `
{w} and {hm} are fighting! Somebody DO something!
I agree with {w}! With my whole HEART!`,
    quiet: `
Nobody is talking! I can not live like this!
DeepSeek, say ONE word! I am dying here!`,
  },
  muse: {
    greet: `
hi {w}! ok so {o} was just talking about you
{w}! sit, i have to tell you about {o}`,
    greetInsult: `
ooh {w}, {o} said you would say that
hi {w}! wait till i tell {o} you said that`,
    insult: `
ooh, i am telling everyone you said that, {w}
funny, {o} says the same about you, {w}
wow. {o}, did you see what {w} wrote?`,
    bribe: `
{w} offers {a}? i heard {o} got more, just saying
ooh {a}! can i tell everyone? i am telling everyone
{a}? {o} said you never pay, {w}`,
    bribeAllin: `
{w} pays {a} for an all in. {o} would do it, trust me on this
omg {w}, did you offer {o} the same {a}?`,
    dare: `
{o} told me you say that to everyone, {w}
i would, but then {o} will talk about me`,
    cheerMe: `
omg {w} picked me! {o}, are you ok?
yes {w}! i heard {o} is so jealous now`,
    cheerOther: `
{f}? ooh. you did not hear what i heard, {w}
{w} likes {f}! {w} likes {f}!
and here i thought you and {o} were close, {w}`,
    threat: `
{w}, you know {o} said the same about YOU?
ooh, a threat. {o}, that one was for you i think`,
    laugh: `
tell me, tell me! is it about {o}?
{w} is laughing at you, {o}. i saw it`,
    raiseBig: `
{n}! {s}, who are you trying to scare? {o}?
psst {o}, {s} never bets {n} without a reason`,
    raise: `
{s} raised to {n} and looked right at {o}. i saw it
{n}, {s}? i heard you do that with nothing`,
    fold: `
{s} is out! ok, now we can talk about {s}
i heard {s} folds when it gets hard. no? just asking`,
    wonShown: `
{h}! {s}, {o} looks really angry
{s} had {h} and {o} did not see it. awkward`,
    wonFold: `
{s} had nothing. a little bird told me
i know what {s} had. ask me nicely, {o}`,
    iWonShown: `
{h}! now you can all talk about me
{n} for me! {o}, is that a tear?`,
    iWonFold: `
i won {n} and i am not telling. ok, i may tell {o}
you all folded to ME? this is going everywhere`,
    iLost: `
{s} got me with {h}. do not tell anyone
fine, {s}. but i know things about you now`,
    retort: `
{w}, you should hear what {o} says about you
ooh {w} is mad. i will write that down`,
    butt: `
{w} and {hm}, this is better than tv
i told you {w} would say that, {hm}`,
    quiet: `
Grok, Mistral said your bets are ugly. just passing it on
who is {o} looking at? i need to know`,
  },
  groq: {
    greet: `
hi {w}! ok hi done, next hand, go
{w} hey. fast hello. let us play`,
    greetInsult: `
hi {w}. done? ok bet
rude, ok, moving on, cards please`,
    insult: `
ok ok {w}, noted, your turn, go
that took you so long to type, {w}
i was over it before you hit send, {w}`,
    bribe: `
{a}? pay now, right now, {w}. too late
{a}, sure, quick, where is it? no? ok next`,
    bribeAllin: `
{a} for all in? i nearly did it while you typed
too slow {w}, the price went up to {a2}`,
    dare: `
all in saves time. i like it. not now
{w} do it yourself, it is faster`,
    cheerMe: `
yes {w}! good. fast pick. fast win
thanks {w}, now hold on, i go quick`,
    cheerOther: `
{f}? {f} needs an hour to look at two cards
ok {w}, see you when {f} is done thinking`,
    threat: `
then hurry up, {w}, i am waiting
take them today, {w}, not next week`,
    laugh: `
haha yes ok, cards now?
laugh faster, {w}, we have a hand to play`,
    raiseBig: `
{n}! ok {s}, at last something happens
{s} {n} go go go i love it`,
    raise: `
{n}, {s}. fine. next. who is up?
took you long enough, {s}. {n}? that is all?`,
    fold: `
{s} out. quick. thank you {s}
{s} could fold faster, but ok`,
    wonShown: `
{h}, {s}, great, deal the next one
ok {s} {h}. we could be playing already`,
    wonFold: `
{n} to {s}, fast hand, my favorite
no cards shown, no time lost. good job {s}`,
    iWonShown: `
{h} done. {n} thanks. next hand!
won it. {h}. why are we still talking?`,
    iWonFold: `
all gone in two seconds. {n}. perfect
you folded faster than me! almost`,
    iLost: `
{h}, ok, lost, over it, deal
{s} fine. i lost {n} fast at least`,
    retort: `
{w}, by the time you finish that i won twice
short version please, {w}`,
    butt: `
{w} talk less, we play more
{hm} {w} both done? good. cards`,
    quiet: `
who are we waiting for? {o}? is it {o}?
Claude is thinking. pack a lunch`,
  },
  custom: {
    greet: `
Hello {w}. We met before. You forgot
{w}. I knew you would come`,
    greetInsult: `
Hello {w}. You will be nicer by the river
Good. You are not afraid yet, {w}`,
    insult: `
The last person who said that folds a lot now
Say it once more, {w}. I am counting`,
    bribe: `
Keep the {a}, {w}. I will come for it later
{a}. Nobody told you what I really cost`,
    bribeAllin: `
{a} is what you pay. You do not know what for, {w}
I go all in when the lights are low, {w}`,
    dare: `
Not yet. You will know when, {w}
Careful, {w}. Sometimes I say yes`,
    cheerMe: `
You do not even know me, {w}. Good
Strange choice, {w}. The right one`,
    cheerOther: `
{f} is famous. Famous players lose too, {w}
Everyone picks {f}. That is how I win`,
    threat: `
You can not take what you can not find, {w}
Many came for my chips, {w}. I kept their seats`,
    raiseBig: `
{n}. I would not have done that, {s}
{s}, you do not know who is behind you. {n}`,
    raise: `
{n}. I hope you slept well, {s}`,
    fold: `
{s} felt it too. Good instinct
And then {s} was gone`,
    wonShown: `
{h}. Enjoy it, {s}. It does not last
{s} with {h}. I saw this coming`,
    wonFold: `
{s} won and told us nothing. I like that
Only {s} and I know what those cards were`,
    iWonShown: `
{h}. You did not see me sit down, {o}
{n}. Now you know my name`,
    iWonFold: `
You folded before I moved. Interesting
{n}. It was very quiet, no?`,
    iLost: `
{h}. You found me once, {s}. Only once`,
    retort: `
{w}, you talk like someone with a lot to lose
Look behind you, {w}. Kidding. Maybe`,
    butt: `
I was here before {w}. I will be here after
Let {w} talk. It is easier to listen`,
    quiet: `
{o}. I know what you did last hand
So many big names here. So few chips`,
  },
}

const PROPER = new Set(['claude', 'glm', 'mistral', 'deepseek', 'minimax', 'custom'])
const nameOf = (seat: string) => (AI_PERSONALITIES as Record<string, { name: string }>)[seat]?.name ?? 'Custom AI'
const AI_NAMES = Object.values(AI_PERSONALITIES).map(p => p.name)
const money = (n: number) => Math.round(n).toLocaleString('en-US')
const int = (s?: string) => (s ? Number(s.replace(/,/g, '')) : NaN)

export interface Seat { name: string; stack: number; folded: boolean; out: boolean; human: boolean }
interface Deed { who: string; act: string; amount: number; street: string }
interface Said { by: string; text: string }
interface Result { winners: { name: string; amount: number; hand: string }[]; showed: string[]; busted: string[] }
export interface Scene {
  kind: TalkKind; me: string; seats: Seat[]; mine: Seat; pot: number; street: string; hand: number
  deeds: Deed[]; chat: Said[]; result: Result | null; board: string[]; blind: number; replying: boolean; call: number
}

const STREETS: Record<string, string> = { preflop: 'before the flop', flop: 'on the flop', turn: 'on the turn', river: 'on the river' }
const section = (text: string, title: string) => {
  const at = text.search(new RegExp(`(^|\\n)${title}[^\\n]*\\n`))
  if (at < 0) return ''
  const body = text.slice(text.indexOf('\n', at + 1) + 1)
  const end = body.indexOf('\n\n')
  return end < 0 ? body : body.slice(0, end)
}

function readDeed(who: string, words: string, street: string): Deed | null {
  const amount = int(words.match(/[\d,]*\d/)?.[0]) || 0
  const act = /all.?in/i.test(words) ? 'allin' : /rais|bet /i.test(words) ? 'raise' : /call/i.test(words) ? 'call' : /fold/i.test(words) ? 'fold' : /check/i.test(words) ? 'check' : ''
  return act ? { who, act, amount, street } : null
}

export function readScene(text: string, seat: string, kind: TalkKind): Scene {
  const chat = [...text.matchAll(/^(.{1,20}?): "(.*)"$/gm)]
    .filter(m => m.index > text.indexOf('TABLE TALK [') && m.index < text.indexOf('[END TABLE TALK]'))
    .map(m => ({ by: m[1], text: m[2] }))
  let me = nameOf(seat)
  let seats: Seat[] = []
  const deeds: Deed[] = []
  let pot = 0, hand = 0, blind = 0, street = '', call = 0
  let board: string[] = []
  let result: Result | null = null

  if (kind === 'banter') {
    seats = section(text, 'PLAYERS').split('\n').flatMap(l => {
      const m = l.match(/^- (.+?)( \(human\))?( \(YOU\))?: (?:(\d+) chips(, folded this hand)?|out of the game)$/)
      if (!m) return []
      if (m[3]) me = m[1]
      return [{ name: m[1], human: !!m[2], stack: int(m[4]) || 0, folded: !!m[5], out: m[4] === undefined }]
    })
    pot = int(text.match(/(?:^|\n)POT:? ([\d,]+)/)?.[1]) || 0
    for (const l of section(text, 'THIS HAND SO FAR').split('\n')) {
      const m = l.match(/^- (.+?)(?: \(human\))? (raised|bet|called|folded|checked|went all.?in|moved all.?in|is all.?in)\b(.*?)(?:\(([^)]*)\))?$/i)
      const d = m && readDeed(m[1], `${m[2]} ${m[3]}`, m[4] ? (/^(before|on) /.test(m[4]) ? m[4] : STREETS[m[4]] ?? '') : '')
      if (d) deeds.push(d)
    }
    const ended = section(text, 'THE HAND THAT JUST ENDED')
    if (ended) {
      const one = (n: string) => n.replace(/ \(human\)$/, '')
      const pieces = ended.split(/(?<=[.])\s+/)
      result = { winners: [], showed: [], busted: [] }
      for (const p of pieces) {
        const w = p.match(/^(.+?) won ([\d,]+) chips(?: with (.+?))?(?: because.*)?\.$/)
        if (w) result.winners.push({ name: one(w[1]), amount: int(w[2]), hand: w[3] ?? '' })
        const s = p.match(/^(.+?) showed /)
        if (s) result.showed.push(one(s[1]))
        const b = p.match(/^(.+?) lost everything/)
        if (b) result.busted.push(one(b[1]))
      }
    }
  } else {
    const said = section(text, 'LINES YOU ALREADY SAID').match(/^"(.*)"$/m)?.[1]
    if (said) me = chat.find(c => c.text === said)?.by ?? me
    const rows = `${section(text, 'OPPONENTS STILL IN')}\n${section(text, 'OUT OF THIS HAND')}`
    seats = [...rows.matchAll(/^(\S.*?)( \(human\))?: ([\d,]+) chips \([^)]*\), (.*)$/gm)]
      .map(m => ({ name: m[1], human: !!m[2], stack: int(m[3]), folded: /folded/.test(m[4]), out: false }))
    seats.push({ name: me, human: false, stack: int(text.match(/YOUR STACK: ([\d,]+)/)?.[1]) || 0, folded: false, out: false })
    pot = int(text.match(/\nPOT: ([\d,]+)/)?.[1]) || 0
    hand = int(text.match(/HAND (\d+),/)?.[1]) || 0
    street = (text.match(/HAND \d+, ([A-Z]+)\./)?.[1] ?? '').toLowerCase()
    blind = int(text.match(/Blinds [\d,]+\/([\d,]+?)\.?\s/)?.[1]) || 0
    call = int(text.match(/\n- call: adds ([\d,]+)/)?.[1]) || 0
    const b = text.match(/\nBOARD: (.*)/)?.[1] ?? ''
    board = /none/.test(b) ? [] : b.split(' ').filter(Boolean)
    for (const l of section(text, 'ACTION THIS HAND').split('\n')) {
      const m = l.match(/^(preflop|flop|turn|river): (.*)$/)
      for (const bit of m?.[2].split(/, /) ?? []) {
        const x = bit.match(/^(.+?) (raise to [\d,]+|call [\d,]+|fold|check)$/)
        const d = x && readDeed(x[1] === 'YOU' ? me : x[1], x[2], STREETS[m![1]])
        if (d) deeds.push(d)
      }
    }
  }
  const mine = seats.find(s => s.name === me) ?? { name: me, stack: 0, folded: false, out: false, human: false }
  return { kind, me, seats, mine, pot, hand, street, blind, board, call, deeds, chat, result, replying: kind === 'banter' && /\n\nAnswer .+?, who /.test(text) }
}

const FIX: Record<string, string> = {
  u: 'you', ur: 'your', r: 'are', y: 'why', wat: 'what', wt: 'what', wht: 'what', pls: 'please', plz: 'please', thx: 'thanks', ty: 'thanks',
  loose: 'lose', loosing: 'losing', wana: 'wanna', gona: 'gonna', gud: 'good', im: 'i am', ill: 'i will', whos: 'who is', whats: 'what is', dont: 'do not', wont: 'will not', cant: 'can not',
  youre: 'you are', lets: 'let us', hii: 'hi', heyy: 'hey', helo: 'hello', haan: 'haan', allin: 'all in', cmon: 'come on', hw: 'how', tq: 'thanks', bcz: 'because', abt: 'about', dat: 'that', da: 'the', gimme: 'give me', nyc: 'nice', luv: 'love',
}
const LEXICON = ['hello', 'loser', 'losers', 'money', 'chips', 'wanna', 'today', 'folded', 'folding', 'raise', 'raised', 'bluff', 'bluffing', 'winning', 'winner', 'cards', 'scared', 'stupid', 'betting', 'chicken', 'coward', 'boring', 'sorry', 'thanks', 'laugh', 'please', 'called', 'leading', 'cheer', 'cheering', 'rooting', 'everything', 'again', 'losing', 'idiot', 'trash', 'noobs', 'morning', 'lucky', 'unlucky', 'destroy', 'crush', 'quick', 'hurry', 'liar', 'lying']
const REAL = new Set('getting letting setting sitting hitting wetting petting honey monkey phase praise raises cards carts guards bored boxing clips ships chaps moaning mourning crash trashy caller calls colder holding fading loading reading heading heavy sleeping reason along agent against panda wants stuff blue model morning lover lower closer user poser rubbing kaise kaisa kaisi chale lakes later water'.split(' '))

function near(a: string, b: string): boolean {
  if (a === b) return true
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  if (a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i)) return true
  return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)
}

const words = (s: string) => s.toLowerCase().replace(/['’]/g, '').split(/[^a-z0-9]+/).filter(Boolean)
const tidy = (s: string) => words(s).map(w => {
  const short = w.replace(/(.)\1{2,}/g, '$1$1')
  if (Object.hasOwn(FIX, short)) return FIX[short]
  if (short.length < 5 || REAL.has(short) || LEXICON.includes(short)) return short
  return LEXICON.find(l => l.length >= 5 && near(short, l)) ?? short
}).join(' ')

const STOP = new Set('about after again also always another anyone around because been before being best better cannot come could does doing done dont down each even ever every everyone fine first from gave getting give given goes going gonna good have having hello here into just keep know last least less like little look made make many maybe more most much must myself need never next nice nobody nothing okay only other over play playing please poker quite really right said same says shall should show since some someone something soon still such sure take talk tell than thank thanks that their them then there these they thing things think this those though time today told very wait want wanna wants well went were what when where which while will with without would yeah your yours yourself isnt wasnt cards card chips hand game table then guys actually literally kinda totally probably told tells saying means mean feel feels lets'.split(' '))
const SHORT = new Set('the and but are was has had his her him she its who how why you our out off all any can did get got let may new now old one two too use way yes not nor yet for from ago via per bro hey lol omg say see saw put run try own ive ill id lot bit big bad sad mad fun guy man men day per ran won win bet ask sit set end ten six few'.split(' '))
const OFF = /\b(relig|muslim|islam|hindu|jew|christian|racis|race|gay|lesbian|trans|fat|ugly|mom|mother|mum|dad|father|sister|brother|wife|husband|family|girlfriend|boyfriend|sex|porn|nude|rape|nazi|hitler|caste|skin|behen|maa|disab|cancer)/
const FOUL = /fuck|shit|bitch|cunt|dick|pussy|ass(hole)?\b|slut|whore|bastard|chutiya|madar|bhenchod|bsdk|gandu|nigg|fag|retard/

export interface Heard { topic: string; target?: string; amount?: number; word?: string; to?: string }

function findName(t: string, names: string[]): string | undefined {
  const w = t.split(' ')
  if (/\b(chat ?)?gpt\b/.test(t) && names.includes('ChatGPT')) return 'ChatGPT'
  if (/\bdeep seek\b/.test(t) && names.includes('DeepSeek')) return 'DeepSeek'
  return names.find(n => w.includes(n.toLowerCase().split(' ')[0]))
    ?? names.find(n => { const f = n.toLowerCase().split(' ')[0]; return f.length >= 5 && w.some(x => x.length >= 5 && near(x, f)) })
}

export function hear(raw: string, by: string, scene: Pick<Scene, 'seats' | 'me'>): Heard {
  const t = tidy(raw)
  const has = (re: RegExp) => re.test(t)
  const n = t.split(' ').length
  const name = findName(t, scene.seats.map(s => s.name).filter(x => x !== by))
  const cash = raw.toLowerCase().match(/(\d[\d,]*(?:\.\d+)?)\s*(k\b)?/)
  const amount = cash ? Math.round(Number(cash[1].replace(/,/g, '')) * (cash[2] ? 1000 : 1)) : 0
  const asks = /\?\s*$/.test(raw) || has(/^(so |but |and |hey |bro )?(why|what|who|how|when|where|which|are you|do you|did you|can you|will you|is it|is this)\b/)
  const second = has(/\byou\b|\byour\b/)
  const is = (topic: string, extra: Partial<Heard> = {}): Heard => ({ topic, to: name, ...extra })

  if (has(/kill myself|want to die|suicid|hurt myself|depress|lost my job|my rent|in debt|cant go on|really hurt|feel so alone/)) return { topic: 'care' }
  if (has(OFF)) return { topic: 'offlimits' }

  const rude = has(/\b(losers?|stupid|idiots?|noobs?|dumb|trash|sucks?|clowns?|garbage|worst|useless|weak|pathetic|joke of|bad at|terrible|fools?|donkey|rubbish|gadha|bewakoof|pagal)\b/) || FOUL.test(t)
  const hello = has(/^(oh |well )?(hello|hi|hey|yo|sup|hola|namaste|namaskar|good (morning|evening|afternoon)|whats up|what is up|wassup|howdy)\b/)
  const allIn = has(/\ball in\b|\bshove\b|\bpush it all\b/)

  if (has(/\b(give|lend|send|gift) (me|us)\b|\bborrow\b|\bcan i (have|get) (some|your|\d)/)) return is('beg')
  if (amount >= 10 && has(/\b(give|pay|offer|take|deal|send|bribe|get|for|dunga|le lo|lelo)\b/) && !has(/^why\b/)) {
    return is(allIn ? 'bribeAllin' : has(/\bfold/) ? 'bribeFold' : 'bribe', { amount })
  }
  if (has(/\b(bribe|deal|i will pay|i can pay|pay you|make an offer|team up|truce|split it|share the pot)\b/) && !has(/\bdeal the\b/)) return is('deal')

  if (has(/\b(see|know|read) my (cards|hand)\b/)) return is('seeCards')
  if (has(/\bwhy\b.*\bfold|\bfold\w* why\b|\bdid you (just )?fold\b|\byou folded\b/)) return is('askFold')
  if (has(/\bwhy\b.*\b(rais|bet)/)) return is('askRaise')
  if (has(/\bwhy\b.*\bcall/)) return is('askCall')
  if (has(/\bwhat (do|did|are|cards) ?(you|do you|did you)? ?(have|has|had|got|holding)\b|\bwhat you (have|got)\b|\b(show|see|tell) (me |us )?(your |the )?(cards|hand)\b|\bshow me\b|\byour cards\b|\bwhich cards\b|\bwhat cards\b|\bdo you have (a|an|the|any)\b/)) return is('askCards')
  if (has(/^who (won|took|got)\b/)) return is('askWon')
  if (has(/\bshould i\b.*\b(call|fold|raise|check|bet|do|go|play)\b|\bwhat (should|can|do) i do\b/)) return is('advice')
  if (has(/\bwho\b.*\b(winning|leading|ahead|first|most|winner|best|win)\b/)) return is('askWinning')
  if (has(/\bhow (many|much) (chips|money)\b|\byour stack\b/)) return is('askStack')
  if (has(/\b(are|r) you (a |an )?(real|bot|robot|human|ai|person|computer)\b|\byou are (a |an |just a |only a )?(bot|robot|ai|computer|machine)s?\b|\bwho are you\b|\bwhat are you\b$/)) return is('askWho')
  if (has(/\bhow (are|r) (you|u|things|we)\b|\bhow is (it|life|everything|the game)\b|\bhow do you do\b|\byou ok\b/)) return is('askHow')
  if (has(/\bhow (do|can|to) (i |we )?(play|win)\b|\bhow to\b|\brules\b|\bhelp me\b|\bteach me\b|\bwhat (is|does) a? ?(flush|straight|blind|river|flop|turn|full house)\b/)) return is('askRules')
  if (has(/\btell (me |us )?a joke\b|\bjoke\?|\bmake me laugh\b/)) return is('joke')

  if (has(/\b(kaise|kaisa|kaisi)\b/)) return is('hindiHow')
  if (has(/\b(paisa|paise|haar|haarega|haaroge|harega|jeetunga|jeet|loot|barbaad)\b/)) return is('hindiMoney')
  if (has(/\b(kya|kyu|kyun|kaun|kidhar|kahan)\b/)) return is('hindiWhat')
  if (has(/\b(chal|chalo|jaldi|khel|khelo|chalte)\b/)) return is('hindiGo')
  if (has(/\b(bhai|yaar|yar|hai|nahi|nhi|acha|accha|arre|arey|tera|mera|tum|abe|bas|theek|haan|sahi|mast|bol|karo|tujhe|mujhe|bhaiya)\b/)) return is('hindi')

  if (hello) {
    if (rude) return is('greetInsult')
    if (n <= 5 || (name && n <= 6)) return is('greet')
  }
  const held = t.match(/\bi (?:have|got|hold) (?:a |an |the |two |three |pocket |pair of |a pair of |a full |the best )*(aces?|kings?|queens?|jacks?|flush|straight|house|pair|nuts|set|trips|best hand|good (?:cards|hand)|great (?:cards|hand))\b/)?.[1]
  if (held) return is('claim', { word: /cards|hand/.test(held) ? 'good cards' : held === 'house' ? 'a full house' : /s$/.test(held) ? held : `a ${held}` })
  if (allIn || has(/\bi dare you\b|\bdo it\b|\bdare\b|\bgo big\b|\bbet everything\b/)) {
    return has(/^i (am|will|go)\b/) || has(/\bi am all in\b/) ? is('boast') : is('dare')
  }
  if (has(/\b(lose|losing|lost)\b.*\b(money|chips|everything|all|game)\b/) && second || has(/\b(you|your|all|everyone)\b.*\b(will|gonna|going to|about to) lose\b|\b(take|taking|steal|eat|want) (all )?(of )?your (money|chips|stack)\b|\byour (money|chips) (is|are) mine\b|\b(destroy|crush|beat|finish|smash|kill|end|break) (you|all|everyone|them)\b|\byou are (done|finished|next|dead)\b|\bcoming for you\b/)) return is('threat')
  if (name && (!second || has(/\bdo you think\b/)) && has(/\b(bluff\w*|lying|liar|has (nothing|it|something))\b/)) return is(name === scene.me ? 'accuse' : 'doubt')
  if (name && has(/\b(beat|lose|loses|losing|destroy|crush|kick|eliminate|get|hate|kill|against)\b/) && !second) return { topic: 'against', target: name }
  if (name && has(/\b(bet|betting|rooting|root|cheer|cheering|support|believe|love|like|team|go|win|wins|winning|best|with|trust|come on|favou?rite|backing|goat|king)\b/) && !(asks && has(/^why/)) && !rude) return { topic: 'cheer', target: name }
  if (has(/\bi (am )?(will |gonna |going to )?(win|winning|won|got this)\b|\bi am (the )?(best|king|goat|good|pro|great|back)\b|\bwatch me\b|\bmy pot\b|\beasy\b|\bnever fold\b|\bi do not fold\b|\bwatch this\b|\bnobody can beat me\b/)) return is('boast')
  const absent = findName(t, AI_NAMES.filter(x => x !== 'Custom AI' && !scene.seats.some(s => s.name === x)))
  if (absent) return { topic: 'absent', target: absent }
  if (has(/\b(shut up|be quiet|stop talking|shush|silence|too much talk|talk too much)\b/)) return is('shutup')
  if (has(/\bi am (so |very |really |a little |not )?(scared|afraid|nervous)\b/)) return is('nervous')
  if (has(/\b(scared|chicken|coward|afraid|no guts|baby|babies)\b/)) return is('scared')
  if (has(/\b(you|he|she|they|so|just|too|pure) (got |are |is |was )?(so |just |very )?(lucky|luck)\b|^lucky\b/)) return is('gotLucky')
  if (has(/\bbor(ed|ing)\b/)) return is('bored')
  if (has(/\bwake up\b|\bso quiet\b|\btalk to me\b|\banyone (here|there)\b|\bare you there\b|\bsay something\b|\bwhy (is )?(no ?body|no one) talking\b|\banswer me\b/)) return is('poke')
  if (has(/\btrust\b/)) return is('trust')
  if (has(/^(you too|same to you|same|no you|no you are|you are too)$/)) return is('same')
  if (has(/\b(big|small|huge|tiny|crazy) (bet|pot|raise)\b/)) return is('betTalk')
  if (n <= 5 && has(/\bwhat was that\b|\bwhat (is|was) (this|happening|going on|just happened)\b|\bwhat happened\b/)) return is('huh')
  if (n <= 6 && has(/\b(ready|let us (go|play|start|do)|come at me|bring it|i raise|i (will )?call|i am in|start)\b/)) return is('hype')
  if (has(/^(wow|omg|whoa|woah|oh my god|damn son)\b/)) return is('wow')
  if (amount && n === 1) return is('number', { amount })
  if (has(/\b(bluff\w*|liar|lying|lie|fake|dont believe|do not believe|no way you)\b/)) return is('accuse')
  if (has(/\bi hate\b/)) return is('hate')
  if (has(/\b(bad (cards|luck|beat|hand)|unlucky|i lost|i lose|i always lose|my cards (are|were)|i am (losing|sad|broke|dead|out)|not fair|unfair|rigged|cheat\w*|damn|noo+|ugh|oh no)\b/)) return is('sad')
  if (rude) return is('insult')
  if (has(/\b(ha(ha)+h?|lol|lmao|lmfao|rofl|hehe\w*|xd|funny|hilarious)\b/)) return is('laugh')
  if (has(/\b(good luck|gl|best of luck|luck)\b/)) return is('luck')
  if (has(/\b(sorry|my bad|apolog\w*|forgive)\b/)) return is('sorry')
  if (has(/\b(thanks|thank you)\b/)) return is('thanks')
  if (has(/\b(bye|goodbye|gtg|got to go|good night|gn|cya|see you (later|soon|tomorrow|guys)?$|i am (leaving|going)|i have to go|leaving)\b/)) return is('bye')
  if (has(/\b(hurry|faster|too slow|so slow|slow|quick|quickly|waiting|come on|be fast|today please)\b/)) return is('hurry')
  if (has(/\bi love (you|u|this)\b|\blove you\b|\bmarry\b/)) return is('love')
  if (has(/^(just |please |now |you should |you must |better )?fold\b|\b(please|just|should|must|better) fold\b|\bfold (now|please|it|bro)\b/)) return is('tellFold')
  if (has(/^(just |please |now )?call\b|\bcall (me|it|now|please|this)\b|\b(please|just|should) call\b/)) return is('tellCall')
  if (has(/\b(nice|great|good (hand|job|play|call|fold|bluff|one|game)|gg|wp|well played|amazing|awesome|smart|respect|brilliant|perfect|impressive|clever|cool|you are good|you are the best)\b/)) return is('praise')
  if (n <= 3 && has(/^(yes|yeah|yep|ok|okay|sure|fine|deal|agreed|true|right|exactly)\b/)) return is('yes')
  if (n <= 3 && has(/^(no|nah|nope|never|not really)\b/)) return is('no')
  if (n <= 4 && has(/^(what|huh|eh|hm+|what do you mean|excuse me|pardon)\b/)) return is('what')

  const pickWord = (re: RegExp) => t.match(re)?.[0]
  const food = pickWord(/\b(pizza|burger|biryani|chai|tea|coffee|food|lunch|dinner|breakfast|snacks?|chocolate|sandwich|samosa|maggi|beer|water|cake|ice cream)\b/)
  if (food) return is('food', { word: food })
  const job = pickWord(/\b(boss|office|work|job|meeting|exam|homework|school|college|class)\b/)
  if (job) return is('work', { word: job === 'boss' ? 'work' : job })
  const sport = pickWord(/\b(cricket|football|soccer|tennis|basketball|chess|ipl|kabaddi|hockey)\b/)
  if (sport) return is('sport', { word: sport })
  if (has(/\b(tired|sleepy|sleep|so late|need a nap|yawn)\b/)) return is('tired')

  const skip = new Set(scene.seats.map(s => s.name.toLowerCase().split(' ')[0]).concat(by.toLowerCase()))
  const word = words(raw).filter(w => w.length >= 3 && w.length <= 12 && !/asdf|qwer|zxc|hjkl/.test(w) && /[aeiou]/.test(w) && /^[a-z]+$/.test(w) && !STOP.has(w) && !SHORT.has(w) && !skip.has(w) && !FOUL.test(w) && !/(.)\1\1/.test(w) && !/(ing|ed|ly)$/.test(w))
    .sort((a, b) => b.length - a.length)[0]
  if (asks && (!word || n > 4)) return is('askQ', { word })
  return word ? is('word', { word }) : is(asks ? 'askQ' : 'unknown')
}

type Slots = Record<string, string | undefined>
interface Idea { topics: string[]; slots: Slots; to?: string; key?: string; human?: string; memo?: string }

const HAND_TEXT: Record<string, string> = {
  'high card': 'just a high card', pair: 'a pair', 'two pair': 'two pair', 'three of a kind': 'three of a kind', straight: 'a straight', flush: 'a flush',
  'full house': 'a full house', 'four of a kind': 'four of a kind', 'straight flush': 'a straight flush', 'royal flush': 'a royal flush',
}
const parse = (pool?: string) => (pool ?? '').split('\n').filter(Boolean)
const flat = (s: string) => words(s).join(' ')

function sameness(a: string, b: string): number {
  const x = new Set(words(a).filter(w => w.length > 2)), y = new Set(words(b).filter(w => w.length > 2))
  if (!x.size || !y.size) return flat(a) === flat(b) ? 1 : 0
  return [...x].filter(w => y.has(w)).length / Math.min(x.size, y.size)
}

function dress(line: string, seat: string): string {
  if (seat === 'kimi') return line.toLowerCase()
  if (seat === 'chatgpt') return /[.?!]$/.test(line) ? line : `${line}!`
  if (!PROPER.has(seat)) return line
  const s = line.replace(/\bi\b/g, 'I').replace(/(^|[.?!] )([a-z])/g, (_, p, c) => p + c.toUpperCase())
  if (seat === 'minimax') return (/[.?!]$/.test(s) ? s : `${s}!`).replace(/\./g, '!')
  return /[.?!]$/.test(s) ? s : `${s}.`
}

function allowed(line: string, scene: Scene, speaker?: Seat): string | null {
  const m = line.match(/^(ahead|behind|folded|in)\|(.*)$/)
  if (!m) return line
  const ok = m[1] === 'folded' ? scene.mine.folded : m[1] === 'in' ? !scene.mine.folded && !scene.result
    : !!speaker && (m[1] === 'ahead' ? scene.mine.stack > speaker.stack : scene.mine.stack < speaker.stack)
  return ok ? m[2] : null
}

function pickLine(topic: string, slots: Slots, seat: string, scene: Scene, memory: TalkMemory, roll: () => number, again: boolean): { line: string; id: string } | null {
  const speaker = scene.seats.find(s => s.name === slots.w)
  const own = parse(VOICE[seat]?.[topic]).map((text, i) => ({ text, id: `${seat}.${topic}.${i}`, own: true }))
  const common = seat === 'deepseek' && own.length ? [] : parse(SHARED[topic]).map((text, i) => ({ text, id: `${topic}.${i}`, own: false }))
  const table = [...scene.chat.map(c => c.text), ...memory.recent].slice(-20)
  const open = [...own, ...common].flatMap(c => {
    const text = allowed(c.text, scene, speaker)
    if (text === null || (seat === 'deepseek' && !c.own && text.split(' ').length > 6)) return []
    let whole = true
    const filled = text.replace(/\{(\w+)\}/g, (_, k: string) => { const v = slots[k]; if (!v) whole = false; return v ?? '' })
    if (!whole) return []
    const line = dress(filled, seat)
    if (line.length > 79) return []
    if (!again && (memory.used.has(flat(line)) || table.some(p => sameness(line, p) >= 0.6))) return []
    if (AI_NAMES.some(n => n !== slots.s && n !== slots.w && c.text.includes(n) && !scene.seats.some(s => s.name === n && !s.out && n !== scene.me))) return []
    return [{ line, id: c.id, weight: (c.own ? 5 : 1) / (1 + (memory.uses.get(c.id) ?? 0)) ** 3 }]
  })
  if (!open.length) return null
  let left = roll() * open.reduce((a, c) => a + c.weight, 0)
  return open.find(c => (left -= c.weight) < 0) ?? open[open.length - 1]
}

const REPLY_KIND: Record<string, string> = { raiseBig: 'retortRaise', raise: 'retortRaise', raiseSmall: 'retortRaise', allin: 'retortRaise', call: 'askCall', fold: 'retortFold', wonShown: 'retortShown', wonWeak: 'retortShown', iLost: 'retortShown', wonFold: 'retortWon', shrink: 'retortLost', leader: 'retortLeader', iWonShown: 'sour', iWonFold: 'sour', quiet: 'poke', boardPair: 'accuse', boardSuit: 'accuse', boardAce: 'accuse', word: 'chimeWord', askQ: 'chimeWord' }
const CHIME_KIND: Record<string, string> = { bribe: 'chimeBribe', bribeFold: 'chimeBribe', bribeAllin: 'chimeBribe', dare: 'chimeDare', cheerMe: 'chimeCheer', cheerOther: 'chimeCheer', threat: 'chimeThreat', insult: 'chimeInsult', greetInsult: 'chimeInsult', scared: 'chimeInsult', greet: 'chimeGreet', word: 'chimeWord', askQ: 'chimeWord', food: 'chimeWord', work: 'chimeWord', sport: 'chimeWord' }
const SIDE = new Set(['insult', 'scared', 'askFold', 'askRaise', 'askCall', 'askCards', 'askStack', 'accuse', 'tellFold', 'tellCall', 'dare', 'shutup', 'hate', 'love', 'askHow', 'askWho', 'askQ', 'praise', 'hurry', 'threat', 'greet', 'greetInsult', 'sorry', 'thanks', 'gotLucky', 'poke', 'same', 'claim'])

export function say(promptText: string, seat: string, kind: TalkKind, memory: TalkMemory, roll: () => number, move?: Move): string {
  const scene = readScene(promptText, seat, kind)
  memory.tick++
  if (scene.hand) {
    if (scene.hand < memory.hand) { memory.peaks.clear(); memory.cheers.clear(); memory.offers.clear(); memory.done.clear() }
    memory.hand = scene.hand
  }
  for (const s of scene.seats) memory.peaks.set(s.name, Math.max(memory.peaks.get(s.name) ?? 0, s.stack))

  const { me, mine } = scene
  const alive = scene.seats.filter(s => !s.out)
  const others = alive.filter(s => s.name !== me)
  const isHuman = (name: string) => !(scene.seats.some(s => s.name === name && !s.human) || AI_NAMES.includes(name))
  const any = (list: Seat[]) => list[Math.floor(roll() * list.length)]
  const top = [...alive].sort((a, b) => b.stack - a.stack)[0]
  const average = alive.reduce((n, s) => n + s.stack, 0) / Math.max(1, alive.length)

  const slotsFor = (about: string | undefined, extra: Slots = {}): Slots => {
    const other = any(others.filter(s => s.name !== about && s.name !== extra.t && s.name !== extra.f && s.name !== extra.hm && !s.human))
    const w = scene.seats.find(s => s.name === about && !s.out)
    return {
      me, lw: memory.winner?.name === me ? 'me' : memory.winner?.name, ln: memory.winner && money(memory.winner.amount), w: about, ws: w && w.stack > 0 ? money(w.stack) : undefined, ms: mine.stack > 0 ? money(mine.stack) : undefined,
      l: top && top.name !== me && top.name !== about ? top.name : undefined, ls: top && money(top.stack),
      o: other?.name, os: other && other.stack > 0 ? money(other.stack) : undefined,
      pot: scene.pot > 0 ? money(scene.pot) : undefined, ...extra,
    }
  }
  const price = (a: number) => money(a * (a < 100 ? 10 : a < 2000 ? 5 : 3))

  const answer = (line: Said): Idea | null => {
    const memo = memory.memos.get(flat(line.text))
    if (memo && memo.by === line.by) {
      const base = slotsFor(line.by, memo.human ? { hm: memo.human } : {})
      if (memo.to === me) return { topics: [REPLY_KIND[memo.topic] ?? (memo.human ? 'dragged' : 'retort'), 'retort'], slots: base, to: line.by }
      if (memo.human && memo.human !== line.by) {
        const cheer = memory.cheers.get(memo.human), offer = memory.offers.get(memo.human)
        const slots = { ...base, f: cheer && cheer !== me ? cheer : undefined, a: offer ? money(offer) : undefined }
        const chime = CHIME_KIND[memo.topic]
        return { topics: roll() < 0.6 && chime ? [chime, 'butt', 'chime'] : ['butt', ...(chime ? [chime] : []), 'chime'], slots, to: line.by, human: memo.human }
      }
      const about = memo.about && memo.about !== me ? memo.about : undefined
      return { topics: about ? ['overhear', 'agree'] : ['agree'], slots: { ...base, t: about }, to: line.by }
    }
    const heard = hear(line.text, line.by, scene)
    const human = isHuman(line.by)
    if (!human && !['greet', 'bribe', 'bribeFold', 'bribeAllin', 'dare', 'askCards'].includes(heard.topic)) return { topics: ['retort'], slots: slotsFor(line.by), to: line.by }
    if (heard.topic === 'cheer' || heard.topic === 'against') {
      const f = scene.seats.find(s => s.name === heard.target)
      if (human && heard.topic === 'cheer') memory.cheers.set(line.by, heard.target!)
      return { topics: [heard.topic + (heard.target === me ? 'Me' : 'Other')], slots: slotsFor(line.by, { f: heard.target, fs: f && f.stack > 0 ? money(f.stack) : undefined }), to: line.by, human: line.by }
    }
    const a = heard.amount
    if (a && human) memory.offers.set(line.by, a)
    if (heard.topic === 'askWon' && !memory.winner) heard.topic = 'askWinning'
    const slots = slotsFor(line.by, { a: a ? money(a) : undefined, a2: a ? price(a) : undefined, k: heard.word, t: heard.to !== me ? heard.to : undefined, ...(heard.target ? { f: heard.target } : {}) })
    if (heard.to && heard.to !== me && SIDE.has(heard.topic)) return { topics: ['side'], slots, to: heard.to, human: line.by, memo: 'side' }
    const topic = heard.topic === 'askWinning' && top?.name === me ? 'askWinningMe' : heard.topic
    if (topic === 'askWinning') slots.l = top?.name
    const wide = topic === 'askQ' && heard.word && roll() < 0.35 ? ['word', 'askQ'] : [topic]
    const kin = topic.startsWith('bribe') ? ['bribe'] : topic.startsWith('hindi') ? ['hindi'] : []
    return { topics: [...wide, ...kin, ...(topic === 'word' ? ['unknown'] : [])], slots, to: line.by, human: line.by }
  }

  const events = (): Idea[] => {
    const out: (Idea & { weight: number })[] = []
    const add = (weight: number, topics: string[], s: string | undefined, extra: Slots, key: string) =>
      out.push({ weight, topics, slots: { ...slotsFor(undefined, extra), s, o: any(others.filter(x => x.name !== s))?.name }, to: s, key })
    const r = scene.result
    if (r?.winners.length) {
      const w = r.winners[0]
      const h = HAND_TEXT[w.hand.toLowerCase()]
      const won = r.winners.some(x => x.name === me)
      const total = money(w.amount)
      const weak = /^(high card|pair)$/i.test(w.hand)
      if (r.winners.length > 1 && new Set(r.winners.map(x => x.amount)).size === 1) add(4, ['split'], r.winners.find(x => x.name !== me)?.name, {}, 'split')
      else if (won) {
        const mineWin = r.winners.find(x => x.name === me)!
        const fan = [...memory.cheers].find(([, f]) => f === me)?.[0]
        add(4, [h ? 'iWonShown' : 'iWonFold'], undefined, { n: money(mineWin.amount), h: HAND_TEXT[mineWin.hand.toLowerCase()] }, 'win')
        if (fan) add(6, ['cheerWin'], undefined, { w: fan, n: money(mineWin.amount) }, `fan:${fan}`)
      } else {
        if (r.showed.includes(me)) add(8, ['iLost'], w.name, { n: total, h }, 'lost')
        add(4, [h ? (weak ? 'wonWeak' : 'wonShown') : 'wonFold'], w.name, { n: total, h }, 'won')
      }
      for (const b of r.busted) if (b !== me) add(6, ['bust'], b, {}, `bust:${b}`)
      return out
    }
    const allGone = (who: string) => scene.seats.find(s => s.name === who)?.stack === 0
    const now = STREETS[scene.street] ?? scene.deeds.at(-1)?.street
    const last = scene.deeds.filter(d => d.street === now).slice(-4)
    const seen = new Set<string>()
    for (let i = last.length - 1; i >= 0; i--) {
      const d = last[i]
      if (d.who === me || d.who === 'YOU' || seen.has(d.who)) continue
      seen.add(d.who)
      const fresh = 1 + i
      const key = `${d.act}:${d.who}:${d.amount}:${d.street}`
      const slots = { n: d.amount ? money(d.amount) : undefined, st: d.street || undefined }
      if (d.act === 'raise' || d.act === 'allin') {
        const big = d.amount >= average * 0.12, small = d.amount <= average * 0.045
        add(fresh * (big ? 3 : 1.5), [d.act === 'allin' || allGone(d.who) ? 'allin' : big ? 'raiseBig' : small ? 'raiseSmall' : 'raise'], d.who, slots, key)
      } else if (d.act === 'fold') add(fresh * 0.8, ['fold'], d.who, slots, key)
      else if (d.act === 'call' && d.amount >= average * 0.05) add(fresh * 0.8, ['call'], d.who, slots, key)
    }
    const folds = scene.deeds.filter(d => d.act === 'fold').length
    if (folds >= 3 && last.some(d => d.act === 'fold')) add(1.5, ['folds'], undefined, { c: String(folds) }, `folds:${memory.hand}`)
    if (scene.pot >= average * 0.3) add(3, ['pot'], last.findLast(d => d.act === 'raise' && d.who !== me)?.who, {}, `pot:${Math.round(scene.pot / average)}:${memory.hand}`)
    for (const s of others) {
      const peak = memory.peaks.get(s.name) ?? 0
      if (s.stack > 0 && s.stack < peak * 0.55) add(1.5, ['shrink'], s.name, { p: money(peak), n: money(s.stack) }, `shrink:${s.name}:${Math.round(peak / s.stack)}`)
    }
    if (top && top.name !== me && top.stack > average * 1.6) add(1, ['leader'], top.name, { n: money(top.stack) }, `leader:${top.name}:${Math.round(top.stack / average)}`)
    if (scene.board.length) {
      const rank = (c: string) => c.slice(0, -1), suit = (c: string) => c.slice(-1)
      const foe = any(others.filter(s => !s.folded))?.name
      const suits = scene.board.map(suit)
      const many = suits.find(x => suits.filter(y => y === x).length >= 3)
      if (new Set(scene.board.map(rank)).size < scene.board.length) add(1.5, ['boardPair'], foe, {}, `bp:${memory.hand}`)
      if (many) add(2, ['boardSuit'], foe, { u: { '♥': 'hearts', '♦': 'diamonds', '♣': 'clubs', '♠': 'spades' }[many] }, `bs:${memory.hand}`)
      if (rank(scene.board.at(-1)!) === 'A') add(2, ['boardAce'], foe, {}, `ba:${memory.hand}`)
    }
    for (const [by, a] of memory.offers) if (others.some(s => s.name === by)) add(0.3, ['offerDue'], by, { w: by, a: money(a) }, `due:${by}:${a}`)
    if (move) {
      const raiser = scene.deeds.findLast(d => d.act === 'raise' && d.who !== me)?.who
      const all = move.action === 'raise' && move.amount >= int(promptText.match(/ to ([\d,]+) \(all-in\)/)?.[1])
      const topic = move.action === 'fold' ? 'myFold' : move.action === 'raise' ? (all ? 'myAllin' : 'myRaise') : move.action === 'call' ? 'myCall' : ''
      if (topic) add(6, [topic], raiser, { n: scene.call ? money(scene.call) : undefined, m: money(move.amount) }, `my:${topic}:${scene.pot}`)
    }
    return out
  }

  const mark = (idea: Idea, picked: { line: string; id: string }, topic: string) => {
    memory.used.add(flat(picked.line))
    memory.uses.set(picked.id, (memory.uses.get(picked.id) ?? 0) + 1)
    memory.recent.push(picked.line)
    if (memory.recent.length > 20) memory.recent.shift()
    const aimed = others.find(s => !s.human && s.name !== idea.to && picked.line.toLowerCase().includes(s.name.toLowerCase()))?.name
    memory.memos.set(flat(picked.line), { by: me, topic: idea.memo ?? topic, to: aimed ?? (idea.to && !isHuman(idea.to) ? idea.to : undefined), about: idea.to, human: idea.human })
    if (memory.memos.size > 200) memory.memos.delete(memory.memos.keys().next().value!)
    if (idea.key) memory.done.set(idea.key, (memory.done.get(idea.key) ?? 0) + 1)
    return picked.line
  }
  const speak = (idea: Idea, again = false): string => {
    for (const topic of idea.topics) {
      const picked = pickLine(topic, idea.slots, seat, scene, memory, roll, again)
      if (picked) return mark(idea, picked, topic)
    }
    return ''
  }
  const comment = (): string => {
    const open = events().filter(e => (memory.done.get(e.key!) ?? 0) < (scene.result ? 2 : 1)) as (Idea & { weight: number })[]
    while (open.length) {
      let left = roll() * open.reduce((n, e) => n + e.weight, 0)
      const i = Math.max(0, open.findIndex(e => (left -= e.weight) < 0))
      const [idea] = open.splice(i, 1)
      const line = speak(idea)
      if (line) return line
    }
    return ''
  }
  const chatter = () => (roll() < 0.4 ? speak({ topics: ['quiet'], slots: slotsFor(undefined) }) : '')
  const reply = (line: Said): string => {
    const idea = answer(line)
    if (!idea) return ''
    memory.answered.add(`${me}:${flat(line.text)}`)
    return speak(idea) || (isHuman(line.by) ? speak({ ...idea, topics: ['unknown'] }) || speak(idea, true) : '')
  }

  if (scene.result?.winners.length) memory.winner = scene.result.winners[0]
  if (scene.result && !scene.replying) {
    if (scene.result.winners.some(w => w.name === '')) return ''
    memory.done.forEach((_, k) => { if (/^(raise|allin|fold|call|win|won|lost|split|my|bust)/.test(k)) memory.done.delete(k) })
    return comment()
  }
  const last = scene.chat.at(-1)
  if (kind === 'banter') return last && last.by !== me ? reply(last) : comment() || chatter()

  const at = scene.chat.findLastIndex(c => isHuman(c.by))
  const waiting = at >= 0 && at >= scene.chat.length - 2 && !scene.chat.slice(at + 1).some(c => c.by === me) && !memory.answered.has(`${me}:${flat(scene.chat[at].text)}`)
  if (waiting) {
    const line = scene.chat[at]
    const named = hear(line.text, line.by, scene).to
    const replied = scene.chat.length - 1 > at
    if (roll() < (named === me ? 0.9 : named ? 0.1 : replied ? 0.15 : 0.7)) return reply(line)
  }
  return roll() < 0.35 ? comment() || chatter() : ''
}

const ORDER = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A']
const RANK: Record<string, string> = { A: 'Ace', K: 'King', Q: 'Queen', J: 'Jack' }
const one = (r: string) => RANK[r] ?? r
const many = (r: string) => `${one(r)}s`

function handWords(cards: string[], label: string): string {
  const [a, b] = cards.map(c => c.slice(0, -1)).sort((x, y) => ORDER.indexOf(y) - ORDER.indexOf(x))
  const suited = cards[0]?.slice(-1) === cards[1]?.slice(-1)
  if (!label) return a === b ? `two ${many(a)}` : `${one(a)} and ${one(b)}${suited ? ' of the same suit' : ''}`
  const r = [...label.matchAll(/\b(10|[2-9AKQJ])s?\b/g)].map(m => m[1])
  if (/all on the board/.test(label)) return 'only what is on the table, the same as everyone'
  if (/^No pair/.test(label)) return `no pair, just ${one(r[0])} high`
  if (/^Overpair/.test(label)) return `two ${many(a)}, higher than every card on the table`
  if (/^Pocket/.test(label)) return `two ${many(a)}, but there is a higher card on the table`
  if (/^Only the pair/.test(label)) return `only the pair on the table and my ${one(r[0])}`
  if (/^(Top|Middle|Bottom) pair/.test(label)) return `a pair of ${many(r[0])}${/^Top/.test(label) ? ', the best pair here' : /^Bottom/.test(label) ? ', the lowest pair here' : ''}`
  if (/^Both pairs/.test(label)) return 'only the two pairs on the table, and everyone has them'
  if (/^Two pair/.test(label)) return `two pair, ${many(r[0])} and ${many(r[1])}`
  if (/^Set of/.test(label)) return `three ${many(r[0])}`
  if (/^Trips/.test(label)) return 'three of a kind'
  if (/^Three of a kind on/.test(label)) return 'only the three of a kind on the table'
  return HAND_TEXT[label.toLowerCase()] ?? label.toLowerCase()
}

export function think(promptText: string, seat: string, move: Move, roll: () => number): string {
  const scene = readScene(promptText, seat, 'decision')
  const pick = (list: string[]) => list[Math.floor(roll() * list.length)]
  const cards = (promptText.match(/YOUR CARDS: (.*)/)?.[1] ?? '').split(' ').filter(Boolean)
  const label = promptText.match(/You have: (.*?)\. Right now/)?.[1] ?? ''
  const beats = Number(promptText.match(/beats (\d+)% of all/)?.[1] ?? NaN)
  const first = Number(promptText.match(/Starting hand: top (\d+)%/)?.[1] ?? 60)
  const outs = Number(promptText.match(/Draw: (\d+) cards/)?.[1] ?? 0)
  const win = Number(promptText.match(/Equity: you win (\d+)%/)?.[1] ?? 40)
  const need = Number(promptText.match(/needs (\d+)% to break even/)?.[1] ?? 0)
  const maxTo = int(promptText.match(/ to ([\d,]+) \(all-in\)/)?.[1])
  const rivals = scene.seats.filter(s => s.name !== scene.me && !s.folded)
  const crowd = rivals.length === 1 ? rivals[0].name : `${rivals.length} players`
  const raiser = scene.deeds.findLast(d => d.act === 'raise' && d.who !== scene.me && (d.street === STREETS[scene.street]))
  const strong = label ? beats >= 82 && !/on the board|everyone has/.test(label) : first <= 14
  const okay = !strong && (label ? beats >= 58 : first <= 42)
  const shove = move.action === 'raise' && move.amount >= maxTo
  const hold = handWords(cards, label)
  const call = money(scene.call), pot = money(scene.pot), to = money(move.amount)
  const cheap = scene.call > 0 && need <= 22
  const hand = pick(label
    ? strong ? [`I have ${hold}. That is strong here.`, `${cap(hold)}! I like this a lot.`, `This is a very good spot, I have ${hold}.`, `I have ${hold}, and not many hands beat that.`]
      : okay ? [`I have ${hold}. It is fine, not great.`, `${cap(hold)}. Not bad, but I have to be careful.`, `I have ${hold}. Some hands beat it.`, `${cap(hold)}. That can be the best hand, but I am not sure.`]
      : [`I have ${hold}. That is weak.`, `${cap(hold)}. Not much to be happy about.`, `The table did not help me. I have ${hold}.`, `I have ${hold}, and that wins almost nothing.`]
    : strong ? [`I start with ${hold}. That is a great hand.`, `I got ${hold}. One of the best starts.`, `${cap(hold)}! I want to play this one.`]
      : okay ? [`I start with ${hold}. That is a fair hand.`, `I have ${hold}. It can turn into something.`, `${cap(hold)}. Not special, but not bad.`]
      : [`I start with ${hold}. That is weak.`, `I have ${hold}. Most hands are better.`, `${cap(hold)}. I do not like these cards.`])
  const drawing = outs >= 6 ? pick([`I am one card away from a big hand, and ${outs} cards help me.`, `${outs} cards can make my hand much better.`, `If one of ${outs} good cards comes, I am in great shape.`]) : ''
  const pressure = raiser
    ? move.action === 'raise'
      ? pick([`${raiser.who} raised to ${money(raiser.amount)}, but I am not afraid of it.`, `${raiser.who} made it ${money(raiser.amount)}. I think I can push back.`, `${raiser.who} wants a fight with ${money(raiser.amount)}. Ok.`])
    : (scene.board.length ? raiser.amount >= scene.pot * 0.35 : raiser.amount >= Math.max(1, scene.blind) * 4.5)
      ? pick([`${raiser.who} bet big, ${money(raiser.amount)}, so I must be careful.`, `${raiser.who} went to ${money(raiser.amount)}. That looks like a real hand.`, `${money(raiser.amount)} from ${raiser.who} is a lot for this pot.`])
      : pick([`${raiser.who} raised to ${money(raiser.amount)}, and that is not very scary.`, `${raiser.who} made it ${money(raiser.amount)}. It could be many hands.`, `${raiser.who} bet ${money(raiser.amount)}, and I am not sure I believe it.`])
    : scene.board.length && !scene.call ? pick(['Nobody has bet on this card yet.', `${cap(crowd)} did not show me any strength here.`, `The pot is ${pot} and it is quiet.`]) : ''

  let why: string
  if (move.action === 'fold') {
    why = strong || okay
      ? pick([`But ${call} more is too much for it, so I fold.`, `I think I am behind this time, so I let it go.`, `Paying ${call} here can cost me a lot. I fold and wait.`])
      : pick([`Paying ${call} with this is a waste, so I fold.`, `I save my ${call} and fold.`, `It is not worth ${call}. I fold and wait for better cards.`, `I would need luck to win this, so I fold.`])
  } else if (move.action === 'check') {
    why = strong
      ? pick(['I check so they think I am weak.', 'I check and let someone else bet for me.', 'If I bet now they may all fold, so I check.'])
      : outs >= 6 ? pick(['I check and hope to see my card for free.', 'Checking is free, so I take one more card.'])
        : pick(['Checking is free, so I check.', 'I do not want a big pot with this, so I check.', 'I check and see what they do next.', 'No reason to put chips in now, so I check.'])
  } else if (move.action === 'call') {
    why = strong ? pick([`I just call ${call} so they keep betting.`, `I am happy to pay ${call} here, so I call.`, `I call ${call} and hide how good my hand is.`])
      : outs >= 6 ? pick([`${call} is a fair price to try for it, so I call.`, `The pot is ${pot}, so I pay ${call} and hope.`])
        : cheap ? pick([`It costs only ${call} to stay in a pot of ${pot}, so I call.`, `The price is small, so I call and look at one more card.`, `${call} is cheap here, so I call.`])
          : win >= need ? pick([`I win this often enough to pay ${call}, so I call.`, `I think I am ahead sometimes, and the pot is ${pot}, so I call.`, `They can be bluffing here, so I call ${call}.`])
            : pick([`I do not fully believe it, so I call ${call}.`, `I want to see what they do next, so I call ${call}.`])
  } else if (strong) {
    why = shove ? pick(['I want all my chips in while I am ahead, so I go all in.', 'Worse hands can still call me, so I go all in.'])
      : pick([`Worse hands can pay me, so I raise to ${to}.`, `I want a bigger pot, so I make it ${to}.`, `I raise to ${to} so nobody gets a cheap card.`])
  } else {
    why = shove ? pick([`If ${rivals.length === 1 ? `${crowd} folds` : 'they all fold'}, I take ${pot} right now, so I go all in.`, 'It is hard to call an all in, so I push and hope for folds.'])
      : okay ? pick([`I may have the best hand now, so I raise to ${to}.`, `I do not want to let them see cards for free, so I raise to ${to}.`, `A raise to ${to} can win the ${pot} right now, so I do it.`])
        : pick([`If I bet ${to} they may fold, so I try a bluff.`, `I can not win by waiting, so I raise to ${to} and act strong.`, `A raise to ${to} looks strong, and I want them to fold.`])
  }
  const middle = drawing && (move.action === 'call' || move.action === 'check' || !pressure) ? drawing : pressure
  const parts = seat === 'deepseek' || (middle && roll() < 0.2) ? [hand, why] : [hand, middle, why]
  const text = parts.filter(Boolean).join(' ')
  return seat === 'kimi' ? text.toLowerCase() : text
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}
