
import './index.css';
import { Component, StrictMode, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

type Tab = 'home' | 'games' | 'collection' | 'leaderboard';

const FRAGMENT_REVEAL_ORDER = [17, 3, 24, 9, 1, 28, 12, 20, 5, 15, 0, 26, 8, 22, 11, 29, 6, 18, 2, 14, 25, 7, 19, 4, 27, 10, 23, 13, 21, 16];

function ArtworkFragments({ fragments }: { fragments: number }) {
  const unlockedFragments = new Set(FRAGMENT_REVEAL_ORDER.slice(0, Math.min(30, fragments)));
  return <div className="relative rounded-2xl overflow-hidden border border-violet-500/30" style={{ aspectRatio: '741 / 377' }}><div className="grid grid-cols-6 grid-rows-5 w-full h-full gap-[2px] bg-[#090B16]">{Array.from({ length: 30 }, (_, index) => {
    const unlocked = unlockedFragments.has(index);
    const col = index % 6;
    const row = Math.floor(index / 6);
    return <div key={index} className="relative flex items-center justify-center overflow-hidden" style={{ backgroundColor: unlocked ? '#25213D' : '#15182A', backgroundImage: unlocked ? "url('/artwork/lost-kingdom.jpeg')" : 'none', backgroundSize: '600% 500%', backgroundPosition: `${col * 20}% ${row * 25}%`, backgroundRepeat: 'no-repeat' }} title={`Fragment ${index + 1}`}>{!unlocked && <span className="text-white/40 text-xs md:text-base">??</span>}</div>;
  })}</div></div>;
}

type BoundaryState = { hasError: boolean };
export class GameErrorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  override state: BoundaryState = { hasError: false };
  static getDerivedStateFromError(): BoundaryState { return { hasError: true }; }
  override componentDidCatch(error: Error) { console.error('Shardora render error:', error); }
  override render() {
    if (this.state.hasError) return <main role="alert" className="min-h-screen bg-[#090B16] text-white flex flex-col items-center justify-center p-6 text-center"><h1 className="text-2xl font-bold">Shardora hit a snag</h1><p className="text-gray-300 mt-3">Your saved progress is safe. Reload the game to try again.</p><button className="mt-5 rounded-xl bg-violet-600 px-5 py-3 font-bold" onClick={() => this.setState({ hasError: false })}>Reload game</button></main>;
    return this.props.children;
  }
}


type MatchProfile = { userId: string; username: string; coins: number; fragments: number; streak: number; gamesPlayed: number; completedArtworks: string[]; createdAt: string };
type MatchCard = { index: number; symbol: string };
type MatchResponse = { status: string; message?: string; phase?: 'first' | 'matched' | 'mismatch'; index?: number; symbol?: string; symbols?: string[]; indices?: number[]; matchedCards?: MatchCard[]; matchedIndices?: number[]; attempts?: number; completed?: boolean; profile?: MatchProfile };

export function MemoryMatch({ onProfileUpdated }: { onProfileUpdated: (profile: MatchProfile) => void }) {
  const [symbols, setSymbols] = useState<(string | null)[]>(Array(12).fill(null));
  const [matchedIds, setMatchedIds] = useState<number[]>([]);
  const [flipped, setFlipped] = useState<number[]>([]);
  const [attempts, setAttempts] = useState(0);
  const [completed, setCompleted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadGame = async () => {
    try {
      const response = await fetch('/api/memory-match/start', { method: 'POST' });
      const data = await response.json() as MatchResponse;
      if (!response.ok || data.status !== 'ok') throw new Error(data.message || 'Could not load Memory Match.');
      const restored = Array<string | null>(12).fill(null);
      for (const card of data.matchedCards ?? []) restored[card.index] = card.symbol;
      setSymbols(restored); setMatchedIds(data.matchedIndices ?? []);
      setAttempts(data.attempts ?? 0); setCompleted(data.completed ?? false); setFlipped([]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load Memory Match.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void Promise.resolve().then(loadGame); }, []);

  const handleCardClick = async (index: number) => {
    if (busy || loading || completed || matchedIds.includes(index) || flipped.includes(index)) return;
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/memory-match/flip', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ index }) });
      const data = await response.json() as MatchResponse;
      if (!response.ok || data.status !== 'ok') throw new Error(data.message || 'Could not reveal that card.');
      setAttempts(data.attempts ?? attempts);
      if (data.phase === 'first' && data.index !== undefined && data.symbol) {
        setSymbols(previous => previous.map((value, i) => i === data.index ? data.symbol! : value)); setFlipped([data.index]);
      } else if ((data.phase === 'matched' || data.phase === 'mismatch') && data.indices && data.symbols) {
        setSymbols(previous => previous.map((value, i) => { const pos = data.indices!.indexOf(i); return pos >= 0 ? data.symbols![pos] ?? value : value; }));
        if (data.phase === 'matched') {
          setMatchedIds(data.matchedIndices ?? []); setFlipped([]);
          if (data.completed) setCompleted(true);
          if (data.profile) onProfileUpdated(data.profile);
        } else {
          setFlipped(data.indices);
          window.setTimeout(() => { void (async () => {
            try {
              const clearResponse = await fetch('/api/memory-match/clear-mismatch', { method: 'POST' });
              const clearData = await clearResponse.json() as MatchResponse;
              if (!clearResponse.ok || clearData.status !== 'ok') throw new Error(clearData.message || 'Could not hide unmatched cards.');
              setSymbols(previous => previous.map((value, i) => data.indices!.includes(i) ? null : value)); setFlipped([]);
            } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not hide unmatched cards.'); }
          })(); }, 900);
        }
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not process card selection.'); }
    finally { setBusy(false); }
  };

  return (
    <section className="bg-[#15182A] border border-violet-500/20 rounded-3xl p-5 md:p-7 mb-7">
      <div className="flex justify-between items-center mb-5"><div><p className="text-violet-400 text-xs font-bold tracking-widest">DAILY MINI GAME</p><h2 className="text-2xl font-black mt-1">Memory Match ??</h2></div><span className="bg-yellow-500/10 text-yellow-400 px-3 py-2 rounded-xl text-xs font-bold">+2 FRAGMENTS</span></div>
      <p className="text-gray-400 text-sm mb-5">Find all six matching pairs. Remember the positions of the cards!</p>
      <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
        {Array.from({ length: 12 }, (_, index) => {
          const visible = symbols[index] !== null || matchedIds.includes(index);
          return <button key={index} onClick={() => void handleCardClick(index)} disabled={busy || loading || visible || completed} aria-label={visible ? `Card ${index + 1}: ${symbols[index] ?? 'matched'}` : `Reveal card ${index + 1}`} className={`aspect-square rounded-2xl text-3xl md:text-4xl flex items-center justify-center border transition-all duration-200 ${visible ? 'bg-violet-600 border-violet-400 scale-95' : 'bg-[#24213D] border-white/10 hover:border-violet-400 hover:bg-[#302650]'}`}>{visible ? symbols[index] : '?'}</button>;
        })}
      </div>
      {loading && <p className="text-center text-violet-300 py-4">Loading your saved board?</p>}
      {error && <p role="alert" className="text-center text-red-300 text-sm mt-4">{error}</p>}
      <div className="flex justify-between mt-5 text-sm"><span className="text-gray-400">Attempts: {attempts}</span><span className="text-violet-300 font-bold">Pairs: {matchedIds.length / 2}/6</span></div>
      <div className="h-2 bg-[#292D42] rounded-full mt-3 overflow-hidden"><div className="h-full bg-violet-500 transition-all duration-300" style={{ width: `${(matchedIds.length / 12) * 100}%` }} /></div>
      {completed && <div className="mt-5 p-4 rounded-xl text-center bg-green-500/10 text-green-400"><h3 className="font-bold text-lg">?? All pairs matched!</h3><p className="text-sm mt-2">You completed Memory Match. Your reward is saved to your profile.</p></div>}
    </section>
  );
}
type PlayerProfile = {
  userId: string;
  username: string;
  coins: number;
  fragments: number;
  streak: number;
  gamesPlayed: number;
  completedArtworks: string[];
  createdAt: string;
};

export const App = () => {
  const [activeTab, setActiveTab] = useState<Tab>('home');
  const [selectedAnswer, setSelectedAnswer] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [claimingReward, setClaimingReward] = useState(false);
const [claimMessage, setClaimMessage] = useState('');
  
  const [fragments, setFragments] = useState(0);
const [coins, setCoins] = useState(0);
const [streak, setStreak] = useState(0);
const [gamesPlayed, setGamesPlayed] = useState(0);

const [username, setUsername] = useState('');
const [profileLoading, setProfileLoading] = useState(true);
const [profileError, setProfileError] = useState('');
  
useEffect(() => {
  let cancelled = false;

  const loadProfile = async () => {
    try {
      setProfileLoading(true);
      setProfileError('');

      const response = await fetch('/api/profile');

      const data = await response.json() as {
        status: string;
        profile?: PlayerProfile;
        message?: string;
      };

      if (!response.ok || data.status !== 'ok' || !data.profile) {
        throw new Error(data.message || 'Unable to load player profile');
      }

      if (cancelled) return;

      // Load the saved Reddit player's information
      setUsername(data.profile.username);
      setCoins(data.profile.coins);
      setFragments(data.profile.fragments);
      setStreak(data.profile.streak);
      setGamesPlayed(data.profile.gamesPlayed);

    } catch (error) {
      if (!cancelled) {
        const message = error instanceof Error
          ? error.message
          : 'Unknown profile error';

        setProfileError(message);
        console.error('Shardora profile loading failed:', error);
      }
    } finally {
      if (!cancelled) {
        setProfileLoading(false);
      }
    }
  };

  void loadProfile();

  return () => {
    cancelled = true;
  };
}, []);



  const correctAnswer = '32';
  const isCorrect = selectedAnswer === correctAnswer;

  
const handleSubmit = async () => {
  if (!selectedAnswer || submitted || claimingReward) return;

  setClaimingReward(true);
  setClaimMessage('');

  try {
    const response = await fetch('/api/claim-number-quest', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        answer: selectedAnswer,
      }),
    });

    const data = await response.json() as {
      status: string;
      message?: string;
      profile?: PlayerProfile;
    };

    if (response.status === 409 && data.status === 'already_claimed') {
      setSubmitted(true);
      setClaimMessage(
        data.message || 'You already claimed today’s reward.'
      );
      return;
    }

    if (response.status === 400) {
      setSubmitted(true);
      setClaimMessage('Incorrect answer. The correct answer is 32.');
      return;
    }

    if (!response.ok || data.status !== 'ok' || !data.profile) {
      throw new Error(data.message || 'Could not save your reward.');
    }

    // Update React using the profile returned by Redis
    setFragments(data.profile.fragments);
    setCoins(data.profile.coins);
    setStreak(data.profile.streak);
    setGamesPlayed(data.profile.gamesPlayed);

    setSubmitted(true);
    setClaimMessage(
      '🎉 Correct! 2 fragments have been saved to your profile!'
    );

  } catch (error) {
    setClaimMessage(
      error instanceof Error
        ? error.message
        : 'Something went wrong. Please try again.'
    );
  } finally {
    setClaimingReward(false);
  }
};

  const progress = Math.min(100, (fragments / 30) * 100);

  const navItems: { id: Tab; label: string; icon: string }[] = [
    { id: 'home', label: 'Home', icon: '⌂' },
    { id: 'games', label: 'Mini Games', icon: '🎮' },
    { id: 'collection', label: 'Collection', icon: '▧' },
    { id: 'leaderboard', label: 'Leaderboard', icon: '♛' },
  ];

  return (
    <main className="min-h-screen bg-[#090B16] text-white">
      <div className="max-w-6xl mx-auto px-4 py-5 md:px-8">

        {/* HEADER */}
        <header className="flex items-center justify-between gap-3 mb-8">
          <div>
            <h1 className="text-2xl md:text-3xl font-black tracking-wider">
              <span className="text-violet-400">SHARD</span>
              <span className="text-white">ORA</span>
              <span className="text-violet-400">.</span>
            </h1>
            <p className="text-xs text-gray-400 tracking-widest">
              REVEAL. COLLECT. TRADE.
            </p>
          </div>

          <div className="flex items-center gap-2 bg-[#191C30] border border-yellow-500/20 rounded-xl px-4 py-2">
            <span className="text-yellow-400 text-xl">◈</span>
            <div>
              <p className="text-xs text-gray-400">YOUR COINS</p>
             <p className="font-bold text-yellow-400">
  {profileLoading ? '...' : coins}
</p>
            </div>
          </div>
        </header>
{profileError && (
  <p className="text-red-400 text-sm mb-4">
    {profileError}
  </p>
)}
        {/* NAVIGATION */}
        <nav aria-label="Main navigation" className="flex gap-2 mb-7 overflow-x-auto overscroll-x-contain pb-1">
          {navItems.map((item) => (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`shrink-0 px-4 md:px-5 py-3 rounded-xl text-sm font-semibold whitespace-nowrap transition-all ${
                activeTab === item.id
                  ? 'bg-violet-600 text-white shadow-lg shadow-violet-900/30'
                  : 'bg-[#171A2B] text-gray-400 hover:text-white'
              }`}
            >
              <span className="mr-2">{item.icon}</span>
              {item.label}
            </button>
          ))}
        </nav>

        {/* HOME */}
        {activeTab === 'home' && (
          <>
            {/* WELCOME BANNER */}
            {username && (
  <p className="text-sm text-violet-300 mb-3">
    Welcome back, {username}!
  </p>
)}
            <section className="rounded-3xl p-6 md:p-9 mb-6 border border-violet-500/30 bg-gradient-to-br from-[#292052] via-[#191A39] to-[#101326]">
              <div className="flex flex-col md:flex-row justify-between gap-5">
                <div>
                  <span className="inline-block text-xs font-bold tracking-wider text-violet-300 bg-violet-400/10 px-3 py-2 rounded-full mb-4">
                    ✦ YOUR DAILY ADVENTURE
                  </span>

                  <h2 className="text-3xl md:text-4xl font-black mb-3">
                    Every piece tells
                    <br />
                    <span className="text-violet-400">
                      a story.
                    </span>
                  </h2>

                  <p className="text-gray-300 text-sm max-w-md">
                    Solve today's challenges, collect mysterious
                    fragments and reveal extraordinary artwork.
                  </p>
                </div>

                <div className="flex items-center justify-center text-7xl md:text-8xl">
                  💎
                </div>
              </div>
            </section>

            {/* PLAYER STATS */}
            <section className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-7">
              {[
                {
  label: 'Fragments',
  value: profileLoading ? '...' : `${fragments}/30`,
  icon: '🧩'
},
               { label: 'Daily streak', value: `${streak} Days`, icon: '🔥' },
{ label: 'Player level', value: `Level ${Math.floor(gamesPlayed / 5) + 1}`, icon: '⭐' },
{ label: 'Games played', value: String(gamesPlayed), icon: '🎮' },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="bg-[#15182A] border border-white/5 rounded-2xl p-4"
                >
                  <div className="text-2xl mb-3">{stat.icon}</div>
                  <p className="text-xl font-bold">{stat.value}</p>
                  <p className="text-xs text-gray-400 mt-1">
                    {stat.label}
                  </p>
                </div>
              ))}
            </section>

            {/* DAILY CHALLENGE */}
            <section className="bg-[#15182A] border border-white/10 rounded-3xl p-5 md:p-7 mb-7">
              <div className="flex justify-between items-center mb-5">
                <div>
                  <p className="text-violet-400 text-xs font-bold tracking-widest">
                    TODAY'S CHALLENGE
                  </p>
                  <h3 className="text-xl font-bold mt-1">
                    Number Quest
                  </h3>
                </div>
                <span className="bg-green-500/10 text-green-400 px-3 py-2 rounded-lg text-xs font-bold">
                  +2 FRAGMENTS
                </span>
              </div>

              <div className="bg-[#0D1020] rounded-2xl p-5 mb-5">
                <p className="text-gray-400 text-sm mb-4">
                  Find the next number in the sequence:
                </p>

                <div className="flex justify-center items-center gap-3 md:gap-5 text-xl md:text-3xl font-black mb-5">
                  {[2, 4, 8, 16].map((number) => (
                    <span
                      key={number}
                      className="bg-[#24203E] text-violet-300 rounded-xl p-3 md:p-4"
                    >
                      {number}
                    </span>
                  ))}
                  <span className="text-yellow-400">?</span>
                </div>

                <p className="text-sm text-gray-300 mb-3">
                  Select your answer:
                </p>

                <div className="grid grid-cols-2 gap-3">
                  {['24', '32', '30', '36'].map((answer) => (
                    <button
                      key={answer}
                      disabled={submitted}
                      onClick={() => setSelectedAnswer(answer)}
                      className={`rounded-xl p-4 font-bold border transition-all ${
                        selectedAnswer === answer
                          ? 'bg-violet-600 border-violet-400 text-white'
                          : 'bg-[#191D32] border-white/10 text-gray-300 hover:border-violet-400'
                      }`}
                    >
                      {answer}
                    </button>
                  ))}
                </div>
              </div>

              
{!submitted ? (
  <>
    <button
      disabled={!selectedAnswer || claimingReward}
      onClick={handleSubmit}
      className="w-full bg-violet-600 hover:bg-violet-500 disabled:opacity-40 rounded-xl py-4 font-bold transition-all"
    >
      {claimingReward ? 'Saving reward...' : 'Submit Answer →'}
    </button>

    {claimMessage && (
      <p className="text-center text-sm text-red-400 mt-3">
        {claimMessage}
      </p>
    )}
  </>
) : (
  <div
    className={`rounded-xl p-4 text-center ${
      isCorrect
        ? 'bg-green-500/10 text-green-400'
        : 'bg-red-500/10 text-red-400'
    }`}
  >
    <p className="font-bold">
      {claimMessage ||
        (isCorrect
          ? '🎉 Correct! You earned 2 fragments!'
          : 'Not quite! The correct answer is 32.')}
    </p>
  </div>
)}


              <p className="text-xs text-gray-500 mt-3 text-center">
                Demo challenge • Rewards are currently temporary
                frontend data.
              </p>
            </section>

            
{/* ARTWORK PROGRESS */}
<section className="bg-[#15182A] border border-white/10 rounded-3xl p-5 md:p-7 mb-7">

  <div className="flex justify-between items-center mb-5">
    <div>
      <p className="text-violet-400 text-xs font-bold tracking-widest">
        YOUR COLLECTION
      </p>
      <h3 className="text-xl font-bold mt-1">
        The Lost Kingdom
      </h3>
    </div>

    <span className="text-sm text-gray-400">
      {fragments}/30
    </span>
  </div>

  {/* REAL ARTWORK FRAGMENTS */}
  <ArtworkFragments fragments={fragments} />

    {/* PROGRESS */}
  <div className="flex justify-between text-xs mt-5 mb-2">
    <span className="text-gray-400">Artwork reveal progress</span>
    <span className="text-violet-300 font-bold">
      {Math.round(progress)}%
    </span>
  </div>

  <div className="h-3 rounded-full bg-[#292D42] overflow-hidden">
    <div
      className="h-full rounded-full bg-gradient-to-r from-violet-600 to-fuchsia-400 transition-all duration-500"
      style={{ width: `${progress}%` }}
    />
  </div>

  <p className="text-xs text-gray-400 mt-4 text-center">
    Complete daily challenges to reveal all 30 artwork fragments.
  </p>

  {fragments >= 30 && (
    <div className="mt-5 text-center bg-green-500/10 text-green-400 p-4 rounded-xl">
      🎉 Congratulations! You revealed The Lost Kingdom!
    </div>
  )}

</section>


            {/* QUICK ACTIONS */}
            <section className="grid grid-cols-2 gap-3 mb-5">
              <button
                onClick={() => setActiveTab('collection')}
                className="bg-[#201B3C] border border-violet-500/20 rounded-2xl p-5 text-left hover:bg-[#302453] transition-all"
              >
                <span className="text-3xl">🖼️</span>
                <p className="font-bold mt-3">My Gallery</p>
                <p className="text-xs text-gray-400 mt-1">
                  View your artwork
                </p>
              </button>

              <button
                onClick={() => setActiveTab('leaderboard')}
                className="bg-[#201B3C] border border-violet-500/20 rounded-2xl p-5 text-left hover:bg-[#302453] transition-all"
              >
                <span className="text-3xl">🏆</span>
                <p className="font-bold mt-3">Leaderboard</p>
                <p className="text-xs text-gray-400 mt-1">
                  See top players
                </p>
              </button>
            </section>
          </>
        )}
        
{/* MEMORY MATCH PAGE */}
{activeTab === 'games' && (
  <MemoryMatch
    onProfileUpdated={(profile) => {
      setFragments(profile.fragments);
      setCoins(profile.coins);
      setStreak(profile.streak);
      setGamesPlayed(profile.gamesPlayed);
    }}
  />
)}


        {/* COLLECTION PAGE */}
        {activeTab === 'collection' && (
          <section className="bg-[#15182A] border border-white/10 rounded-3xl p-6">
            <h2 className="text-2xl font-black mb-2">
              My Gallery 🖼️
            </h2>
            <p className="text-sm text-gray-400 mb-6">
              Your journey towards completing rare artwork.
            </p>

            <div className="bg-[#201B3C] rounded-2xl p-6">
              <ArtworkFragments fragments={fragments} />
              <h3 className="font-bold text-center">
                The Lost Kingdom
              </h3>
              <p className="text-center text-sm text-gray-400 mt-2">
                {fragments}/30 fragments collected
              </p>
              <div className="h-2 bg-[#292D42] rounded-full mt-4 overflow-hidden">
                <div
                  className="h-full bg-violet-500"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          </section>
        )}

        {/* LEADERBOARD PAGE */}
        {activeTab === 'leaderboard' && (
          <section className="bg-[#15182A] border border-white/10 rounded-3xl p-6">
            <h2 className="text-2xl font-black mb-2">
              Leaderboard 🏆
            </h2>
            <p className="text-gray-400 text-sm mb-6">
              Top adventurers in Shardora.
            </p>

            {[
              { name: 'CrystalHunter', score: 1250, rank: '🥇' },
              { name: 'PixelMaster', score: 1100, rank: '🥈' },
              { name: 'QuestKing', score: 950, rank: '🥉' },
              { name: 'You', score: 850, rank: '⭐' },
            ].map((player) => (
              <div
                key={player.name}
                className="flex justify-between items-center border-b border-white/5 py-4"
              >
                <div className="flex gap-3 items-center">
                  <span className="text-xl">{player.rank}</span>
                  <span className="font-semibold">{player.name}</span>
                </div>
                <span className="text-violet-300 font-bold">
                  {player.score} pts
                </span>
              </div>
            ))}

            <p className="text-xs text-gray-500 mt-4">
              Illustrative leaderboard data.
            </p>
          </section>
        )}

        {/* FOOTER */}
        <footer className="text-center text-gray-500 text-xs py-8">
          <p className="font-bold tracking-widest text-violet-400">
            SHARDORA
          </p>
          <p className="mt-2">
            Reveal the mystery. Collect the story.
          </p>
          <p className="mt-3">
            Built for the Reddit Game of the Day Hackathon 2026.
          </p>
        </footer>
      </div>
    </main>
  );
};

const rootElement = document.getElementById('root');
if (rootElement) {
  createRoot(rootElement).render(<StrictMode><GameErrorBoundary><App /></GameErrorBoundary></StrictMode>);
} else {
  document.body.textContent = 'Shardora could not start because its app container is missing. Please reload.';
}
