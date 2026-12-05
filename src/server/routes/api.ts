import { Hono } from 'hono';
import { context, redis, reddit } from '@devvit/web/server';
import type { DecrementResponse, IncrementResponse, InitResponse } from '../../shared/api';

type ErrorResponse = { status: 'error'; message: string };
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
type MemoryMatchSession = {
  cards: string[];
  matchedIndices: number[];
  firstPick: number | null;
  mismatchIndices: [number, number] | null;
  attempts: number;
  completed: boolean;
};

const MEMORY_MATCH_SYMBOLS = ['💎', '🏰', '👑', '🗝️', '🌙', '⚔️'];
export const api = new Hono();

function getIndiaDateKey(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? '00';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function createMemoryMatchCards(): string[] {
  const cards = [...MEMORY_MATCH_SYMBOLS, ...MEMORY_MATCH_SYMBOLS];
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j]!, cards[i]!];
  }
  return cards;
}

function profileKey(userId: string): string { return `shardora:player:${userId}`; }

api.get('/profile', async c => {
  const { userId } = context;
  if (!userId) return c.json({ status: 'error', message: 'User not authenticated.' }, 401);
  try {
    const key = profileKey(userId);
    const saved = await redis.get(key);
    if (saved) return c.json({ status: 'ok', profile: JSON.parse(saved) as PlayerProfile });
    const profile: PlayerProfile = {
      userId,
      username: (await reddit.getCurrentUsername()) ?? 'anonymous',
      coins: 0, fragments: 0, streak: 0, gamesPlayed: 0,
      completedArtworks: [], createdAt: new Date().toISOString(),
    };
    await redis.set(key, JSON.stringify(profile), { nx: true });
    const current = await redis.get(key);
    return c.json({ status: 'ok', profile: current ? JSON.parse(current) as PlayerProfile : profile });
  } catch (error) {
    console.error('Player profile error:', error);
    return c.json({ status: 'error', message: 'Could not load player profile.' }, 500);
  }
});

api.post('/claim-number-quest', async c => {
  const { userId } = context;
  if (!userId) return c.json({ status: 'error', message: 'Please log in to claim rewards.' }, 401);
  try {
    const body = await c.req.json<{ answer?: string }>();
    if (body.answer?.trim() !== '32') return c.json({ status: 'error', message: 'Incorrect answer.' }, 400);
    const today = getIndiaDateKey();
    const key = profileKey(userId);
    const claimKey = `shardora:claim:number-quest:${userId}:${today}`;
    const txn = await redis.watch(key, claimKey);
    const [rawProfile, claim] = await Promise.all([redis.get(key), redis.get(claimKey)]);
    if (claim) { await txn.unwatch(); return c.json({ status: 'already_claimed', message: 'You have already claimed today’s Number Quest reward.' }, 409); }
    if (!rawProfile) { await txn.unwatch(); return c.json({ status: 'error', message: 'Player profile not found.' }, 404); }
    const profile = JSON.parse(rawProfile) as PlayerProfile;
    const updated: PlayerProfile = { ...profile, fragments: Math.min(30, profile.fragments + 2), gamesPlayed: profile.gamesPlayed + 1 };
    await txn.multi();
    await txn.set(key, JSON.stringify(updated));
    await txn.set(claimKey, 'claimed');
    const result = await txn.exec();
    if (result === null) return c.json({ status: 'error', message: 'Profile changed during the reward claim. Please retry.' }, 409);
    return c.json({ status: 'ok', message: 'Number Quest reward saved!', reward: { fragments: 2 }, profile: updated });
  } catch (error) {
    console.error('Number Quest reward error:', error);
    return c.json({ status: 'error', message: 'Could not save your reward.' }, 500);
  }
});

api.post('/memory-match/start', async c => {
  const { userId } = context;
  if (!userId) return c.json({ status: 'error', message: 'Please log in.' }, 401);
  try {
    const today = getIndiaDateKey();
    const sessionKey = `shardora:memory-session:${userId}:${today}`;
    let raw = await redis.get(sessionKey);
    if (!raw) {
      const session: MemoryMatchSession = { cards: createMemoryMatchCards(), matchedIndices: [], firstPick: null, mismatchIndices: null, attempts: 0, completed: false };
      await redis.set(sessionKey, JSON.stringify(session), { nx: true });
      await redis.expire(sessionKey, 172800);
      raw = await redis.get(sessionKey);
    }
    if (!raw) return c.json({ status: 'error', message: 'Could not create the game session.' }, 500);
    let session = JSON.parse(raw) as MemoryMatchSession;
    if (!session.completed && (session.firstPick !== null || session.mismatchIndices !== null)) {
      const txn = await redis.watch(sessionKey);
      const latestRaw = await redis.get(sessionKey);
      if (latestRaw) {
        session = JSON.parse(latestRaw) as MemoryMatchSession;
        session.firstPick = null;
        session.mismatchIndices = null;
        await txn.multi();
        await txn.set(sessionKey, JSON.stringify(session));
        await txn.exec();
      } else {
        await txn.unwatch();
      }
    }
    return c.json({ status: 'ok', cardCount: 12, matchedCards: session.matchedIndices.map(index => ({ index, symbol: session.cards[index] })), matchedIndices: session.matchedIndices, attempts: session.attempts, completed: session.completed });
  } catch (error) {
    console.error('Memory Match start error:', error);
    return c.json({ status: 'error', message: 'Could not start Memory Match.' }, 500);
  }
});

api.post('/memory-match/flip', async c => {
  const { userId } = context;
  if (!userId) return c.json({ status: 'error', message: 'Please log in.' }, 401);
  try {
    const body = await c.req.json<{ index?: number }>();
    const index = body.index;
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= 12) return c.json({ status: 'error', message: 'Invalid card index.' }, 400);
    const today = getIndiaDateKey();
    const sessionKey = `shardora:memory-session:${userId}:${today}`;
    const playerKey = profileKey(userId);
    const claimKey = `shardora:claim:memory-match:${userId}:${today}`;
    const txn = await redis.watch(sessionKey, playerKey, claimKey);
    const raw = await redis.get(sessionKey);
    if (!raw) { await txn.unwatch(); return c.json({ status: 'error', message: 'Start Memory Match first.' }, 404); }
    const session = JSON.parse(raw) as MemoryMatchSession;
    if (session.completed) { await txn.unwatch(); return c.json({ status: 'completed', message: 'Game already completed.' }, 409); }
    if (session.mismatchIndices) { await txn.unwatch(); return c.json({ status: 'error', message: 'Clear the previous mismatch first.' }, 409); }
    if (session.matchedIndices.includes(index)) { await txn.unwatch(); return c.json({ status: 'error', message: 'This card is already matched.' }, 409); }
    if (session.firstPick === null) {
      session.firstPick = index;
      await txn.multi(); await txn.set(sessionKey, JSON.stringify(session));
      const result = await txn.exec();
      if (result === null) return c.json({ status: 'error', message: 'Please retry.' }, 409);
      return c.json({ status: 'ok', phase: 'first', index, symbol: session.cards[index], attempts: session.attempts, matchedIndices: session.matchedIndices });
    }
    const firstIndex = session.firstPick;
    if (firstIndex === index) { await txn.unwatch(); return c.json({ status: 'error', message: 'Choose another card.' }, 400); }
    const firstSymbol = session.cards[firstIndex];
    const secondSymbol = session.cards[index];
    if (!firstSymbol || !secondSymbol) { await txn.unwatch(); return c.json({ status: 'error', message: 'Invalid game session.' }, 400); }
    session.attempts += 1;
    session.firstPick = null;
    if (firstSymbol === secondSymbol) {
      session.matchedIndices.push(firstIndex, index);
      session.completed = session.matchedIndices.length === 12;
      let updatedProfile: PlayerProfile | undefined;
      if (session.completed) {
        const [playerRaw, previousClaim] = await Promise.all([redis.get(playerKey), redis.get(claimKey)]);
        if (!previousClaim) {
          if (!playerRaw) { await txn.unwatch(); return c.json({ status: 'error', message: 'Player profile not found.' }, 404); }
          const profile = JSON.parse(playerRaw) as PlayerProfile;
          updatedProfile = { ...profile, fragments: Math.min(30, profile.fragments + 2), gamesPlayed: profile.gamesPlayed + 1 };
        }
      }
      await txn.multi(); await txn.set(sessionKey, JSON.stringify(session));
      if (session.completed && updatedProfile) { await txn.set(playerKey, JSON.stringify(updatedProfile)); await txn.set(claimKey, 'claimed'); }
      const result = await txn.exec();
      if (result === null) return c.json({ status: 'error', message: 'Game state changed. Please retry.' }, 409);
      return c.json({ status: 'ok', phase: 'matched', symbols: [firstSymbol, secondSymbol], indices: [firstIndex, index], matchedIndices: session.matchedIndices, attempts: session.attempts, completed: session.completed, rewardGranted: Boolean(updatedProfile), profile: updatedProfile });
    }
    session.mismatchIndices = [firstIndex, index];
    await txn.multi(); await txn.set(sessionKey, JSON.stringify(session));
    const result = await txn.exec();
    if (result === null) return c.json({ status: 'error', message: 'Game state changed. Please retry.' }, 409);
    return c.json({ status: 'ok', phase: 'mismatch', symbols: [firstSymbol, secondSymbol], indices: [firstIndex, index], matchedIndices: session.matchedIndices, attempts: session.attempts });
  } catch (error) {
    console.error('Memory Match flip error:', error);
    return c.json({ status: 'error', message: 'Could not process card selection.' }, 500);
  }
});

api.post('/memory-match/clear-mismatch', async c => {
  const { userId } = context;
  if (!userId) return c.json({ status: 'error', message: 'Please log in.' }, 401);
  try {
    const today = getIndiaDateKey();
    const sessionKey = `shardora:memory-session:${userId}:${today}`;
    const txn = await redis.watch(sessionKey);
    const raw = await redis.get(sessionKey);
    if (!raw) { await txn.unwatch(); return c.json({ status: 'error', message: 'Game session not found.' }, 404); }
    const session = JSON.parse(raw) as MemoryMatchSession;
    if (!session.mismatchIndices) { await txn.unwatch(); return c.json({ status: 'ok' }); }
    session.mismatchIndices = null;
    await txn.multi(); await txn.set(sessionKey, JSON.stringify(session));
    const result = await txn.exec();
    if (result === null) return c.json({ status: 'error', message: 'Please retry.' }, 409);
    return c.json({ status: 'ok' });
  } catch (error) {
    console.error('Memory Match reset error:', error);
    return c.json({ status: 'error', message: 'Could not reset the cards.' }, 500);
  }
});

api.get('/init', async c => {
  const { postId } = context;
  if (!postId) return c.json<ErrorResponse>({ status: 'error', message: 'postId is required but missing from context' }, 400);
  try {
    const [count, username] = await Promise.all([redis.get('count'), reddit.getCurrentUsername()]);
    return c.json<InitResponse>({ type: 'init', postId, count: count ? parseInt(count, 10) : 0, username: username ?? 'anonymous' });
  } catch (error) {
    console.error(`API Init Error for post ${postId}:`, error);
    return c.json<ErrorResponse>({ status: 'error', message: error instanceof Error ? `Initialization failed: ${error.message}` : 'Unknown error during initialization' }, 400);
  }
});

api.post('/increment', async c => {
  const { postId } = context;
  if (!postId) return c.json<ErrorResponse>({ status: 'error', message: 'postId is required' }, 400);
  const count = await redis.incrBy('count', 1);
  return c.json<IncrementResponse>({ count, postId, type: 'increment' });
});

api.post('/decrement', async c => {
  const { postId } = context;
  if (!postId) return c.json<ErrorResponse>({ status: 'error', message: 'postId is required' }, 400);
  const count = await redis.incrBy('count', -1);
  return c.json<DecrementResponse>({ count, postId, type: 'decrement' });
});
