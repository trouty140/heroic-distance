import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
} from 'firebase/firestore';
import { db } from '../firebase';
import type {
  LeaderboardEntry,
  LeaderboardSortMode,
  RankTier,
  TacticalAvatarId,
  UserAccount,
} from '../types';
import { getOperatorById } from '../config/armory';
import { getRankFromStats } from '../utils/authStorage';
import { formatCloudErrorMessage } from './operativeCloudDb';

const VALID_AVATARS: TacticalAvatarId[] = [
  'avatar_specter',
  'avatar_wraith',
  'avatar_aegis',
  'avatar_valkyrie',
];

const RANK_ACCENT_MAP: Record<RankTier, string> = {
  Rookie: '#94a3b8',
  Veteran: '#34d399',
  Elite: '#22d3ee',
  Pro: '#60a5fa',
  Master: '#f43f5e',
  Grandmaster: '#facc15',
  Legendary: '#c084fc',
};

export function computeCompositeScore(
  highestDistance: number,
  enemiesDefeated: number
): number {
  const dist = Math.max(0, Math.round(highestDistance));
  const kills = Math.max(0, Math.round(enemiesDefeated));
  return dist * 2 + kills * 28;
}

export interface GlobalLeaderboardResponse {
  topTen: LeaderboardEntry[];
  selfEntry: LeaderboardEntry | null;
  fetchedAt: number;
  totalTrackedOperatives: number;
  globalCount: number;
  selfPublishedGlobal: boolean;
  error?: string;
}

function normalizeRankTier(raw: unknown, fallbackTier: RankTier): RankTier {
  if (
    raw === 'Rookie' ||
    raw === 'Veteran' ||
    raw === 'Elite' ||
    raw === 'Pro' ||
    raw === 'Master' ||
    raw === 'Grandmaster' ||
    raw === 'Legendary'
  ) {
    return raw;
  }
  return fallbackTier;
}

export async function fetchGlobalLeaderboard(
  currentAccount?: UserAccount | null,
  sortMode: LeaderboardSortMode = 'composite',
  cloudUid?: string | null
): Promise<GlobalLeaderboardResponse> {
  const orderField =
    sortMode === 'distance'
      ? 'highestDistance'
      : sortMode === 'kills'
      ? 'enemiesDefeated'
      : 'compositeScore';

  const entries: (Omit<LeaderboardEntry, 'rank'> & { uid?: string })[] = [];
  let queryError: string | undefined;

  try {
    const q = query(
      collection(db, 'leaderboard'),
      orderBy(orderField, 'desc'),
      limit(50)
    );
    const snapshot = await getDocs(q);

    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as Record<string, unknown>;
      const highestDistance =
        typeof data.highestDistance === 'number' && Number.isFinite(data.highestDistance)
          ? Math.max(0, Math.round(data.highestDistance))
          : 0;
      const enemiesDefeated =
        typeof data.enemiesDefeated === 'number' && Number.isFinite(data.enemiesDefeated)
          ? Math.max(0, Math.round(data.enemiesDefeated))
          : 0;
      const runs =
        typeof data.runs === 'number' && Number.isFinite(data.runs)
          ? Math.max(0, Math.round(data.runs))
          : 0;

      const fallbackEval = getRankFromStats({
        distanceRun: highestDistance,
        enemiesDefeated,
        damageDealt: enemiesDefeated * 200,
        goldCollected: 0,
        runs,
        highestDistance,
      });
      const rankTier = normalizeRankTier(data.rankTier, fallbackEval.tier);
      const avatarCandidate = data.avatarId as TacticalAvatarId;
      const avatarId: TacticalAvatarId = VALID_AVATARS.includes(avatarCandidate)
        ? avatarCandidate
        : 'avatar_specter';

      const username =
        typeof data.username === 'string' && data.username.trim()
          ? data.username.trim()
          : 'Operative';

      const isSelf = Boolean(
        (cloudUid && docSnap.id === cloudUid) ||
          (currentAccount &&
            username.toLowerCase() === currentAccount.username.trim().toLowerCase())
      );

      entries.push({
        uid: docSnap.id,
        username,
        avatarId,
        rankTier,
        rankAccentHex: RANK_ACCENT_MAP[rankTier],
        highestDistance,
        enemiesDefeated,
        compositeScore:
          typeof data.compositeScore === 'number' && Number.isFinite(data.compositeScore)
            ? Math.max(0, Math.round(data.compositeScore))
            : computeCompositeScore(highestDistance, enemiesDefeated),
        operatorName:
          typeof data.operatorName === 'string' && data.operatorName.trim()
            ? data.operatorName.trim()
            : 'Specter',
        isSelf,
        source: 'global',
      });
    });

    // If the user is signed in to Cloud and their doc wasn't in the top 50, check directly
    if (cloudUid && !entries.some((e) => e.uid === cloudUid)) {
      try {
        const selfSnap = await getDoc(doc(db, 'leaderboard', cloudUid));
        if (selfSnap.exists()) {
          const data = selfSnap.data() as Record<string, unknown>;
          const highestDistance =
            typeof data.highestDistance === 'number' ? Math.max(0, Math.round(data.highestDistance)) : 0;
          const enemiesDefeated =
            typeof data.enemiesDefeated === 'number' ? Math.max(0, Math.round(data.enemiesDefeated)) : 0;
          const runs = typeof data.runs === 'number' ? Math.max(0, Math.round(data.runs)) : 0;
          const fallbackEval = getRankFromStats({
            distanceRun: highestDistance,
            enemiesDefeated,
            damageDealt: enemiesDefeated * 200,
            goldCollected: 0,
            runs,
            highestDistance,
          });
          const rankTier = normalizeRankTier(data.rankTier, fallbackEval.tier);
          const avatarCandidate = data.avatarId as TacticalAvatarId;
          entries.push({
            uid: selfSnap.id,
            username:
              typeof data.username === 'string' && data.username.trim()
                ? data.username.trim()
                : currentAccount?.username || 'Operative',
            avatarId: VALID_AVATARS.includes(avatarCandidate)
              ? avatarCandidate
              : 'avatar_specter',
            rankTier,
            rankAccentHex: RANK_ACCENT_MAP[rankTier],
            highestDistance,
            enemiesDefeated,
            compositeScore:
              typeof data.compositeScore === 'number'
                ? Math.max(0, Math.round(data.compositeScore))
                : computeCompositeScore(highestDistance, enemiesDefeated),
            operatorName:
              typeof data.operatorName === 'string' && data.operatorName.trim()
                ? data.operatorName.trim()
                : 'Specter',
            isSelf: true,
            source: 'global',
          });
        }
      } catch {
        // ignore secondary lookup error
      }
    }
  } catch (err) {
    queryError = formatCloudErrorMessage(
      err,
      'Unable to reach the Global Vanguard Leaderboard.'
    );
  }

  const globalCount = entries.length;
  const selfPublishedGlobal = entries.some((e) => e.isSelf && e.source === 'global');

  if (currentAccount && !selfPublishedGlobal) {
    const rankEval = getRankFromStats(currentAccount.stats);
    const activeOp = getOperatorById(currentAccount.loadout.operatorId);
    const highestDistance = Math.max(0, Math.round(currentAccount.stats.highestDistance));
    const enemiesDefeated = Math.max(0, Math.round(currentAccount.stats.enemiesDefeated));

    entries.push({
      username: currentAccount.username,
      avatarId: currentAccount.avatarId,
      rankTier: rankEval.tier,
      rankAccentHex: rankEval.accentHex,
      highestDistance,
      enemiesDefeated,
      compositeScore: computeCompositeScore(highestDistance, enemiesDefeated),
      operatorName: activeOp.name.split('"')[1] || activeOp.name,
      isSelf: true,
      source: 'local',
    });
  }

  entries.sort((a, b) => {
    if (sortMode === 'distance') {
      if (b.highestDistance !== a.highestDistance) return b.highestDistance - a.highestDistance;
      return b.enemiesDefeated - a.enemiesDefeated;
    }
    if (sortMode === 'kills') {
      if (b.enemiesDefeated !== a.enemiesDefeated) return b.enemiesDefeated - a.enemiesDefeated;
      return b.highestDistance - a.highestDistance;
    }
    if (b.compositeScore !== a.compositeScore) return b.compositeScore - a.compositeScore;
    if (b.highestDistance !== a.highestDistance) return b.highestDistance - a.highestDistance;
    return b.enemiesDefeated - a.enemiesDefeated;
  });

  const ranked: LeaderboardEntry[] = entries.map((entry, idx) => ({
    rank: idx + 1,
    username: entry.username,
    avatarId: entry.avatarId,
    rankTier: entry.rankTier,
    rankAccentHex: entry.rankAccentHex,
    highestDistance: entry.highestDistance,
    enemiesDefeated: entry.enemiesDefeated,
    compositeScore: entry.compositeScore,
    operatorName: entry.operatorName,
    isSelf: entry.isSelf,
    source: entry.source,
  }));

  return {
    topTen: ranked.slice(0, 10),
    selfEntry: ranked.find((r) => r.isSelf) || null,
    fetchedAt: Date.now(),
    totalTrackedOperatives: ranked.length,
    globalCount,
    selfPublishedGlobal,
    error: queryError,
  };
}
