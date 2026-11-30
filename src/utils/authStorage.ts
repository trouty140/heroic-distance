import type {
  GameStats,
  RankTier,
  TacticalAvatarId,
  UserAccount,
} from '../types';
import { DEFAULT_LOADOUT, DEFAULT_OWNED_ITEMS } from '../config/armory';
import { createEmptyDailyMissionsState } from '../config/dailyMissions';

const ACCOUNTS_KEY = 'heroic_distance_accounts_v1';
const SESSION_KEY = 'heroic_distance_session_v1';
const REMEMBERED_USERNAME_KEY = 'heroic_distance_last_username_v1';

export const TACTICAL_AVATARS: {
  id: TacticalAvatarId;
  label: string;
  role: string;
  accentHex: string;
  secondaryHex: string;
}[] = [
  {
    id: 'avatar_specter',
    label: 'Specter Visor',
    role: 'Recon Ghost',
    accentHex: '#22d3ee',
    secondaryHex: '#083344',
  },
  {
    id: 'avatar_wraith',
    label: 'Crimson Wraith',
    role: 'Strike Assassin',
    accentHex: '#ef4444',
    secondaryHex: '#450a0a',
  },
  {
    id: 'avatar_aegis',
    label: 'Golden Aegis',
    role: 'Siege Commander',
    accentHex: '#facc15',
    secondaryHex: '#422006',
  },
  {
    id: 'avatar_valkyrie',
    label: 'Void Valkyrie',
    role: 'Mythic Sovereign',
    accentHex: '#c084fc',
    secondaryHex: '#3b0764',
  },
];

function hashPasswordSync(username: string, password: string): string {
  const input = `${username.toLowerCase()}::hd_salt_v1::${password}`;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

function readAccountsMap(): Record<string, UserAccount> {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeAccountsMap(map: Record<string, UserAccount>) {
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

export function getActiveSessionUsername(): string | null {
  try {
    return localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

export function getRememberedUsername(): string | null {
  try {
    const username = localStorage.getItem(REMEMBERED_USERNAME_KEY);
    if (!username) return null;
    const account = readAccountsMap()[username.toLowerCase()];
    return account?.username || null;
  } catch {
    return null;
  }
}

function rememberUsername(username: string) {
  try {
    localStorage.setItem(REMEMBERED_USERNAME_KEY, username);
  } catch {
    // Ignore storage errors; the saved account list remains available when possible.
  }
}

export function getActiveAccount(): UserAccount | null {
  const uname = getActiveSessionUsername();
  if (!uname) return null;
  const map = readAccountsMap();
  return map[uname.toLowerCase()] || null;
}

export function listSavedUsernames(): string[] {
  return Object.values(readAccountsMap()).map((u) => u.username);
}

export function listSavedAccounts(): UserAccount[] {
  return Object.values(readAccountsMap()).sort(
    (a, b) => (b.stats?.highestDistance || 0) - (a.stats?.highestDistance || 0)
  );
}

export function registerAccount(opts: {
  username: string;
  password: string;
  avatarId: TacticalAvatarId;
  autoLogin?: boolean;
}): { ok: true; account: UserAccount } | { ok: false; error: string } {
  const cleanName = opts.username.trim();
  if (cleanName.length < 3 || cleanName.length > 18) {
    return { ok: false, error: 'Callsign must be between 3 and 18 characters.' };
  }
  if (!/^[a-zA-Z0-9_-]+$/.test(cleanName)) {
    return { ok: false, error: 'Use only letters, numbers, underscores, or hyphens.' };
  }
  if (opts.password.length < 4) {
    return { ok: false, error: 'Passcode must be at least 4 characters.' };
  }

  const key = cleanName.toLowerCase();
  const map = readAccountsMap();
  if (map[key]) {
    return { ok: false, error: 'An operative with that callsign already exists.' };
  }

  const account: UserAccount = {
    username: cleanName,
    passwordHash: hashPasswordSync(cleanName, opts.password),
    avatarId: opts.avatarId,
    bio: 'Ready for deployment.',
    createdAt: Date.now(),
    stats: {
      distanceRun: 0,
      enemiesDefeated: 0,
      damageDealt: 0,
      goldCollected: 0,
      runs: 0,
      highestDistance: 0,
    },
    wallet: { coins: 500, credits: 75 },
    ownedItems: [...DEFAULT_OWNED_ITEMS],
    loadout: {
      operatorId: DEFAULT_LOADOUT.operatorId,
      weaponId: DEFAULT_LOADOUT.weaponId,
      gadgetIds: [...DEFAULT_LOADOUT.gadgetIds] as [typeof DEFAULT_LOADOUT.gadgetIds[0], typeof DEFAULT_LOADOUT.gadgetIds[1]],
      droneEnabled: true,
      droneModelId: 'drone_sentinel',
    },
    dailyMissions: createEmptyDailyMissionsState(),
  };

  map[key] = account;
  writeAccountsMap(map);
  rememberUsername(cleanName);
  if (opts.autoLogin !== false) {
    try {
      localStorage.setItem(SESSION_KEY, cleanName);
    } catch {}
  }
  return { ok: true, account };
}

export function activateCloudAccount(cloudAccount: UserAccount): UserAccount {
  const map = readAccountsMap();
  const key = cloudAccount.username.toLowerCase();
  const existing = map[key];
  const merged: UserAccount = {
    ...cloudAccount,
    passwordHash: existing?.passwordHash || cloudAccount.passwordHash || '',
  };
  map[key] = merged;
  writeAccountsMap(map);
  rememberUsername(merged.username);
  try {
    localStorage.setItem(SESSION_KEY, merged.username);
  } catch {}
  return merged;
}

export function loginAccount(opts: {
  username: string;
  password: string;
}): { ok: true; account: UserAccount } | { ok: false; error: string } {
  const cleanName = opts.username.trim();
  if (!cleanName || !opts.password) {
    return { ok: false, error: 'Enter both your callsign and passcode.' };
  }
  const map = readAccountsMap();
  const found = map[cleanName.toLowerCase()];
  if (!found) {
    return { ok: false, error: 'Operative callsign not found. Sign up to create one.' };
  }
  if (found.passwordHash !== hashPasswordSync(found.username, opts.password)) {
    return { ok: false, error: 'Incorrect passcode.' };
  }
  try {
    localStorage.setItem(SESSION_KEY, found.username);
  } catch {}
  rememberUsername(found.username);
  return { ok: true, account: found };
}

export function changeAccountPassword(opts: {
  username: string;
  currentPassword: string;
  newPassword: string;
}): { ok: true; account: UserAccount } | { ok: false; error: string } {
  const cleanName = opts.username.trim();
  if (!cleanName) {
    return { ok: false, error: 'Enter your operative callsign.' };
  }
  const map = readAccountsMap();
  const key = cleanName.toLowerCase();
  const found = map[key];
  if (!found) {
    return { ok: false, error: 'Operative callsign not found.' };
  }

  const hasExistingHash = Boolean(found.passwordHash);
  if (hasExistingHash) {
    if (!opts.currentPassword) {
      return { ok: false, error: 'Enter your current passcode.' };
    }
    if (found.passwordHash !== hashPasswordSync(found.username, opts.currentPassword)) {
      return { ok: false, error: 'Current passcode is incorrect.' };
    }
  }

  if (opts.newPassword.length < 4) {
    return { ok: false, error: 'New passcode must be at least 4 characters.' };
  }
  if (hasExistingHash && opts.newPassword === opts.currentPassword) {
    return { ok: false, error: 'New passcode must be different from your current passcode.' };
  }

  const updated: UserAccount = {
    ...found,
    passwordHash: hashPasswordSync(found.username, opts.newPassword),
  };
  map[key] = updated;
  writeAccountsMap(map);
  return { ok: true, account: updated };
}

export function renameAccountUsername(opts: {
  currentUsername: string;
  newUsername: string;
  currentPassword: string;
}): { ok: true; account: UserAccount } | { ok: false; error: string } {
  const oldClean = opts.currentUsername.trim();
  const newClean = opts.newUsername.trim();

  if (newClean.length < 3 || newClean.length > 18) {
    return { ok: false, error: 'Callsign must be between 3 and 18 characters.' };
  }
  if (!/^[a-zA-Z0-9_-]+$/.test(newClean)) {
    return { ok: false, error: 'Use only letters, numbers, underscores, or hyphens.' };
  }

  const map = readAccountsMap();
  const oldKey = oldClean.toLowerCase();
  const newKey = newClean.toLowerCase();
  const found = map[oldKey];
  if (!found) {
    return { ok: false, error: 'Operative account not found.' };
  }
  if (newClean === found.username) {
    return { ok: false, error: 'Enter a different callsign to update your username.' };
  }
  if (newKey !== oldKey && map[newKey]) {
    return { ok: false, error: 'An operative with that callsign already exists.' };
  }
  const wasRemembered = getRememberedUsername()?.toLowerCase() === oldKey;

  let nextPasswordHash = found.passwordHash;
  if (found.passwordHash) {
    if (!opts.currentPassword) {
      return { ok: false, error: 'Enter your current passcode to confirm callsign change.' };
    }
    if (found.passwordHash !== hashPasswordSync(found.username, opts.currentPassword)) {
      return { ok: false, error: 'Current passcode is incorrect.' };
    }
    nextPasswordHash = hashPasswordSync(newClean, opts.currentPassword);
  }

  const updated: UserAccount = {
    ...found,
    username: newClean,
    passwordHash: nextPasswordHash,
  };

  if (newKey !== oldKey) {
    delete map[oldKey];
  }
  map[newKey] = updated;
  writeAccountsMap(map);
  if (wasRemembered) rememberUsername(updated.username);

  try {
    if ((getActiveSessionUsername() || '').toLowerCase() === oldKey) {
      localStorage.setItem(SESSION_KEY, updated.username);
    }
  } catch {}

  return { ok: true, account: updated };
}

export function updateActiveAccount(
  updater: (prev: UserAccount) => UserAccount
): UserAccount | null {
  const uname = getActiveSessionUsername();
  if (!uname) return null;
  const map = readAccountsMap();
  const key = uname.toLowerCase();
  const existing = map[key];
  if (!existing) return null;
  const updated = updater(existing);
  map[key] = updated;
  writeAccountsMap(map);
  return updated;
}

export function signOutAccount() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {}
}

const LAST_SAVE_KEY = 'heroic_distance_last_save_v1';

export function getLastBrowserSaveTime(): number | null {
  try {
    const raw = localStorage.getItem(LAST_SAVE_KEY);
    if (!raw) return null;
    const ts = Number(raw);
    return Number.isFinite(ts) && ts > 0 ? ts : null;
  } catch {
    return null;
  }
}

export function saveAccountToBrowser(account: UserAccount): {
  account: UserAccount;
  savedAt: number;
  totalAccounts: number;
} {
  const map = readAccountsMap();
  const key = account.username.trim().toLowerCase();
  map[key] = account;
  writeAccountsMap(map);
  const savedAt = Date.now();
  try {
    localStorage.setItem(SESSION_KEY, account.username);
    localStorage.setItem(LAST_SAVE_KEY, String(savedAt));
  } catch {}
  return {
    account,
    savedAt,
    totalAccounts: Object.keys(map).length,
  };
}

export interface AccountBackupFile {
  format: 'heroic_distance_operative_backup';
  version: 1;
  exportedAt: number;
  account: UserAccount;
}

export function exportAccountBackupFile(account: UserAccount): {
  filename: string;
  exportedAt: number;
} {
  const exportedAt = Date.now();
  const payload: AccountBackupFile = {
    format: 'heroic_distance_operative_backup',
    version: 1,
    exportedAt,
    account,
  };
  const safeName =
    account.username.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24) || 'operative';
  const filename = `heroic-distance-${safeName}.json`;
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { filename, exportedAt };
}

function clampSafeInt(val: unknown, min: number, max: number, fallback = 0): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? Math.round(val) : fallback;
  return Math.max(min, Math.min(max, n));
}

export function importAccountBackupFile(
  rawText: string,
  opts?: { autoLogin?: boolean }
): { ok: true; account: UserAccount } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'Invalid JSON file. Choose a Heroic Distance operative backup (.json).' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Backup file is empty or malformed.' };
  }

  const envelope = parsed as Record<string, unknown>;
  const rawAccount =
    envelope.format === 'heroic_distance_operative_backup' &&
    envelope.account &&
    typeof envelope.account === 'object'
      ? (envelope.account as Record<string, unknown>)
      : (envelope as Record<string, unknown>);

  const rawUsername =
    typeof rawAccount.username === 'string' ? rawAccount.username.trim() : '';
  if (
    rawUsername.length < 3 ||
    rawUsername.length > 18 ||
    !/^[a-zA-Z0-9_-]+$/.test(rawUsername)
  ) {
    return {
      ok: false,
      error: 'Backup file does not contain a valid operative callsign (3–18 characters).',
    };
  }

  const validAvatars: TacticalAvatarId[] = [
    'avatar_specter',
    'avatar_wraith',
    'avatar_aegis',
    'avatar_valkyrie',
  ];
  const avatarId: TacticalAvatarId = validAvatars.includes(
    rawAccount.avatarId as TacticalAvatarId
  )
    ? (rawAccount.avatarId as TacticalAvatarId)
    : 'avatar_specter';

  const walletRaw = (rawAccount.wallet || {}) as Record<string, unknown>;
  const statsRaw = (rawAccount.stats || {}) as Record<string, unknown>;
  const loadoutRaw = (rawAccount.loadout || {}) as Record<string, unknown>;
  const gadgetsRaw = Array.isArray(loadoutRaw.gadgetIds) ? loadoutRaw.gadgetIds : [];
  const g0 = typeof gadgetsRaw[0] === 'string' ? gadgetsRaw[0] : null;
  const g1 = typeof gadgetsRaw[1] === 'string' ? gadgetsRaw[1] : null;

  const ownedItems = Array.isArray(rawAccount.ownedItems)
    ? Array.from(
        new Set([
          ...DEFAULT_OWNED_ITEMS,
          ...rawAccount.ownedItems.filter((x): x is string => typeof x === 'string'),
        ])
      ).slice(0, 40)
    : [...DEFAULT_OWNED_ITEMS];

  const cleanAccount: UserAccount = {
    username: rawUsername,
    passwordHash:
      typeof rawAccount.passwordHash === 'string' ? rawAccount.passwordHash : '',
    avatarId,
    bio:
      typeof rawAccount.bio === 'string' && rawAccount.bio.trim()
        ? rawAccount.bio.trim().slice(0, 140)
        : 'Ready for deployment.',
    createdAt:
      typeof rawAccount.createdAt === 'number' && Number.isFinite(rawAccount.createdAt)
        ? rawAccount.createdAt
        : Date.now(),
    wallet: {
      coins: clampSafeInt(walletRaw.coins, 0, 10000000, 500),
      credits: clampSafeInt(walletRaw.credits, 0, 10000000, 75),
    },
    stats: {
      distanceRun: clampSafeInt(statsRaw.distanceRun, 0, 100000000, 0),
      enemiesDefeated: clampSafeInt(statsRaw.enemiesDefeated, 0, 10000000, 0),
      damageDealt: clampSafeInt(statsRaw.damageDealt, 0, 1000000000, 0),
      goldCollected: clampSafeInt(statsRaw.goldCollected, 0, 100000000, 0),
      runs: clampSafeInt(statsRaw.runs, 0, 1000000, 0),
      highestDistance: clampSafeInt(statsRaw.highestDistance, 0, 100000, 0),
    },
    ownedItems,
    loadout: {
      operatorId:
        typeof loadoutRaw.operatorId === 'string'
          ? (loadoutRaw.operatorId as UserAccount['loadout']['operatorId'])
          : DEFAULT_LOADOUT.operatorId,
      weaponId:
        typeof loadoutRaw.weaponId === 'string'
          ? (loadoutRaw.weaponId as UserAccount['loadout']['weaponId'])
          : DEFAULT_LOADOUT.weaponId,
      gadgetIds: [
        g0 as UserAccount['loadout']['gadgetIds'][0],
        g1 as UserAccount['loadout']['gadgetIds'][1],
      ],
      droneEnabled:
        typeof loadoutRaw.droneEnabled === 'boolean' ? loadoutRaw.droneEnabled : true,
      droneModelId:
        typeof loadoutRaw.droneModelId === 'string'
          ? (loadoutRaw.droneModelId as UserAccount['loadout']['droneModelId'])
          : 'drone_sentinel',
    },
    dailyMissions: rawAccount.dailyMissions
      ? (rawAccount.dailyMissions as UserAccount['dailyMissions'])
      : createEmptyDailyMissionsState(),
  };

  const map = readAccountsMap();
  map[rawUsername.toLowerCase()] = cleanAccount;
  writeAccountsMap(map);
  try {
    localStorage.setItem(LAST_SAVE_KEY, String(Date.now()));
    if (opts?.autoLogin !== false) {
      localStorage.setItem(SESSION_KEY, cleanAccount.username);
    }
  } catch {}

  return { ok: true, account: cleanAccount };
}

export interface RankEvaluation {
  tier: RankTier;
  points: number;
  nextThreshold: number;
  progressPct: number;
  accentHex: string;
}

const RANK_THRESHOLDS: { tier: RankTier; minPoints: number; accentHex: string }[] = [
  { tier: 'Rookie', minPoints: 0, accentHex: '#94a3b8' },
  { tier: 'Veteran', minPoints: 300, accentHex: '#34d399' },
  { tier: 'Elite', minPoints: 800, accentHex: '#22d3ee' },
  { tier: 'Pro', minPoints: 1500, accentHex: '#60a5fa' },
  { tier: 'Master', minPoints: 2500, accentHex: '#f43f5e' },
  { tier: 'Grandmaster', minPoints: 4000, accentHex: '#facc15' },
  { tier: 'Legendary', minPoints: 6000, accentHex: '#c084fc' },
];

export function getRankFromStats(stats: GameStats): RankEvaluation {
  const points = Math.round(
    stats.enemiesDefeated * 14 +
      stats.highestDistance * 0.65 +
      stats.distanceRun * 0.1 +
      stats.runs * 30
  );

  let idx = 0;
  for (let i = 0; i < RANK_THRESHOLDS.length; i++) {
    if (points >= RANK_THRESHOLDS[i].minPoints) idx = i;
  }

  const current = RANK_THRESHOLDS[idx];
  const next = RANK_THRESHOLDS[idx + 1];
  const progressPct = next
    ? Math.min(
        100,
        Math.max(
          4,
          Math.round(((points - current.minPoints) / (next.minPoints - current.minPoints)) * 100)
        )
      )
    : 100;

  return {
    tier: current.tier,
    points,
    nextThreshold: next ? next.minPoints : current.minPoints,
    progressPct,
    accentHex: current.accentHex,
  };
}

export function createGuestAccount(tag?: string): UserAccount {
  const code = (tag || Math.random().toString(36).slice(2, 6)).toUpperCase().slice(0, 6);
  return {
    username: `Guest_${code}`,
    passwordHash: '',
    avatarId: 'avatar_specter',
    bio: '30-Minute Private Pass Operative',
    createdAt: Date.now(),
    stats: {
      distanceRun: 0,
      enemiesDefeated: 0,
      damageDealt: 0,
      goldCollected: 0,
      runs: 0,
      highestDistance: 0,
    },
    wallet: { coins: 500, credits: 75 },
    ownedItems: [...DEFAULT_OWNED_ITEMS],
    loadout: {
      operatorId: DEFAULT_LOADOUT.operatorId,
      weaponId: DEFAULT_LOADOUT.weaponId,
      gadgetIds: [...DEFAULT_LOADOUT.gadgetIds] as [
        typeof DEFAULT_LOADOUT.gadgetIds[0],
        typeof DEFAULT_LOADOUT.gadgetIds[1],
      ],
      droneEnabled: true,
      droneModelId: 'drone_sentinel',
    },
    dailyMissions: createEmptyDailyMissionsState(),
  };
}
