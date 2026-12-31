// Authentication & Player Profile Store
// Uses Supabase Auth + Postgres `public.profiles` when SUPABASE_URL & SUPABASE_ANON_KEY
// (or SUPABASE_SERVICE_ROLE_KEY) are set in .env. Falls back cleanly to offline server/users.json
// so the WiFi server always runs smoothly even without internet or Supabase credentials!

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const STORE_PATH = path.join(__dirname, 'users.json');

// Lightweight .env loader (no extra dependency needed; existing env vars take priority)
function loadDotEnv() {
  const envPath = path.join(ROOT, '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq < 1) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!(key in process.env)) process.env[key] = val;
    }
  } catch { }
}
loadDotEnv();

const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || '';
const USE_SUPABASE = !!(SUPABASE_URL && SUPABASE_KEY);

const supabase = USE_SUPABASE
  ? createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  : null;

// Create a request-scoped Supabase client carrying the signed-in user's JWT so RLS (auth.uid() = id) works cleanly!
function supaAsUser(accessToken) {
  if (!accessToken || process.env.SUPABASE_SERVICE_ROLE_KEY) return supabase;
  return createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

export function getAuthBackendLabel() {
  return USE_SUPABASE ? 'Supabase (Postgres + Auth)' : 'Local server/users.json (set .env for Supabase)';
}

// --- Offline JSON fallback ---
function loadStore() {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
      if (parsed && typeof parsed.users === 'object' && typeof parsed.secret === 'string') {
        return parsed;
      }
    }
  } catch { }
  return { secret: crypto.randomBytes(32).toString('hex'), users: {} };
}
const store = USE_SUPABASE ? null : loadStore();

function saveStore() {
  if (!store) return;
  try {
    fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to save users store:', err.message);
  }
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (typeof password !== 'string' || !stored) return false;
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 32);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function signToken(email) {
  const payload = Buffer.from(JSON.stringify({ u: email, t: Date.now() })).toString('base64url');
  const sig = crypto.createHmac('sha256', store.secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyLocalToken(token) {
  if (!store || typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', store.secret).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data?.u || !store.users[data.u]) return null;
    return data.u;
  } catch {
    return null;
  }
}

function publicLocalUser(record) {
  return {
    playerUid: record.playerUid || 'RJ1',
    email: record.email || record.username,
    displayName: record.displayName,
    stats: { ...record.stats },
  };
}

function publicSupaUser(profile, fallbackEmail = '') {
  return {
    playerUid: profile?.player_uid || '',
    email: profile?.email || fallbackEmail,
    displayName: profile?.display_name || fallbackEmail.split('@')[0] || 'Player',
    stats: {
      trophies: Number(profile?.trophies) || 0,
      wins: Number(profile?.wins) || 0,
      matches: Number(profile?.matches) || 0,
    },
  };
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 16384) req.destroy();
    });
    req.on('end', () => {
      try { resolve(JSON.parse(body || '{}')); } catch { resolve({}); }
    });
    req.on('error', () => resolve({}));
  });
}

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

function getBearerToken(req) {
  const auth = req.headers.authorization || '';
  return auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DISPLAY_NAME_RE = /^[A-Za-z0-9 _-]{2,16}$/;

async function getOrCreateSupaProfile(authUser, accessToken = '', preferredDisplayName = '') {
  const client = supaAsUser(accessToken);
  const { data: existing } = await client
    .from('profiles')
    .select('*')
    .eq('id', authUser.id)
    .maybeSingle();
  if (existing) return existing;

  const display_name = (
    preferredDisplayName
    || authUser.user_metadata?.display_name
    || authUser.email?.split('@')[0]
    || 'Player'
  ).slice(0, 16);

  const { data: inserted } = await client
    .from('profiles')
    .upsert({
      id: authUser.id,
      email: authUser.email,
      display_name,
      trophies: 0,
      wins: 0,
      matches: 0,
    }, { onConflict: 'id' })
    .select('*')
    .single();
  return inserted || { email: authUser.email, display_name, trophies: 0, wins: 0, matches: 0 };
}

export async function handleAuthRoute(req, res, urlPath) {
  if (urlPath === '/api/auth/config' && req.method === 'GET') {
    return sendJson(res, 200, {
      provider: USE_SUPABASE ? 'supabase' : 'local',
    });
  }

  // --- SIGN UP ---
  if (urlPath === '/api/auth/signup' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const rawDisplay = String(body.displayName || '').trim();
    const defaultName = (email.split('@')[0] || 'Player').replace(/[^A-Za-z0-9 _-]/g, '').slice(0, 16) || 'Player';
    const displayName = rawDisplay || defaultName;
    const password = String(body.password || '');
    const confirmPassword = body.confirmPassword;

    const fieldErrors = {};
    if (!email) fieldErrors.email = 'Email address is required.';
    else if (email.length > 80 || !EMAIL_RE.test(email)) fieldErrors.email = 'Please enter a valid email address.';
    if (rawDisplay && !DISPLAY_NAME_RE.test(rawDisplay)) {
      fieldErrors.displayName = 'Display name must be 2–16 chars (letters, numbers, spaces, _ or -).';
    }
    if (!password) fieldErrors.password = 'Password is required.';
    else if (password.trim().length < 4 || password.length > 32) {
      fieldErrors.password = 'Password must be 4–32 characters (not just spaces).';
    }
    if (confirmPassword === undefined || !String(confirmPassword)) {
      fieldErrors.confirmPassword = 'Please re-enter your password.';
    } else if (password !== String(confirmPassword)) {
      fieldErrors.confirmPassword = 'Passwords do not match.';
    }
    const firstErr = Object.values(fieldErrors)[0];
    if (firstErr) return sendJson(res, 400, { error: firstErr, fieldErrors });

    if (USE_SUPABASE) {
      // Supabase minimum password length is 6 by default
      if (password.length < 6) {
        return sendJson(res, 400, {
          error: 'Supabase requires passwords of at least 6 characters.',
          fieldErrors: { password: 'Use at least 6 characters.' },
        });
      }
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { display_name: displayName } },
      });
      if (error) {
        const isDup = /already|exists/i.test(error.message);
        return sendJson(res, isDup ? 409 : 400, {
          error: error.message,
          fieldErrors: isDup ? { email: 'Email is already registered.' } : {},
        });
      }
      if (!data.session || !data.user) {
        return sendJson(res, 200, {
          needsConfirmation: true,
          error: 'Account created! Please confirm your email in your inbox before logging in.',
        });
      }
      const profile = await getOrCreateSupaProfile(data.user, data.session.access_token, displayName);
      return sendJson(res, 201, { token: data.session.access_token, user: publicSupaUser(profile, email) });
    }

    // Local fallback
    if (store.users[email]) {
      return sendJson(res, 409, {
        error: 'An account with that email already exists.',
        fieldErrors: { email: 'Email is already registered.' },
      });
    }
    const nextNum = Object.keys(store.users).length + 1;
    const record = {
      playerUid: `RJ${nextNum}`,
      email,
      username: email,
      displayName,
      passHash: hashPassword(password),
      stats: { trophies: 0, wins: 0, matches: 0 },
      createdAt: Date.now(),
    };
    store.users[email] = record;
    saveStore();
    return sendJson(res, 201, { token: signToken(email), user: publicLocalUser(record) });
  }

  // --- LOGIN ---
  if (urlPath === '/api/auth/login' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const email = String(body.email || body.username || '').trim().toLowerCase();
    const password = String(body.password || '');

    const fieldErrors = {};
    if (!email) fieldErrors.email = 'Email address is required.';
    else if (email.length > 80 || !EMAIL_RE.test(email)) fieldErrors.email = 'Please enter a valid email address.';
    if (!password) fieldErrors.password = 'Password is required.';
    else if (password.length < 4) fieldErrors.password = 'Password must be at least 4 characters.';
    const firstErr = Object.values(fieldErrors)[0];
    if (firstErr) return sendJson(res, 400, { error: firstErr, fieldErrors });

    if (USE_SUPABASE) {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error || !data.session || !data.user) {
        return sendJson(res, 401, { error: error?.message || 'Invalid email or password.' });
      }
      const profile = await getOrCreateSupaProfile(data.user, data.session.access_token);
      return sendJson(res, 200, { token: data.session.access_token, user: publicSupaUser(profile, email) });
    }

    const record = store.users[email];
    if (!record || !verifyPassword(password, record.passHash)) {
      return sendJson(res, 401, { error: 'Invalid email or password.' });
    }
    return sendJson(res, 200, { token: signToken(email), user: publicLocalUser(record) });
  }

  // --- ME ---
  if (urlPath === '/api/auth/me' && req.method === 'GET') {
    const token = getBearerToken(req);
    if (!token) return sendJson(res, 401, { error: 'Not signed in.' });

    if (USE_SUPABASE) {
      const { data, error } = await supabase.auth.getUser(token);
      if (error || !data?.user) return sendJson(res, 401, { error: 'Session expired.' });
      const profile = await getOrCreateSupaProfile(data.user, token);
      return sendJson(res, 200, { user: publicSupaUser(profile, data.user.email) });
    }

    const email = verifyLocalToken(token);
    if (!email) return sendJson(res, 401, { error: 'Not signed in.' });
    return sendJson(res, 200, { user: publicLocalUser(store.users[email]) });
  }

  // --- PROFILE / MATCH STATS UPDATE ---
  if (urlPath === '/api/auth/profile' && req.method === 'POST') {
    const token = getBearerToken(req);
    if (!token) return sendJson(res, 401, { error: 'Not signed in.' });
    const body = await readJsonBody(req);

    if (USE_SUPABASE) {
      const { data: userData, error: userErr } = await supabase.auth.getUser(token);
      if (userErr || !userData?.user) return sendJson(res, 401, { error: 'Not signed in.' });
      const current = await getOrCreateSupaProfile(userData.user, token);
      const patch = {};
      if (typeof body.displayName === 'string') {
        const clean = body.displayName.trim().slice(0, 16);
        if (clean) patch.display_name = clean;
      }
      if (body.recordMatch === true) {
        patch.matches = (Number(current.matches) || 0) + 1;
        if (body.win === true) {
          patch.wins = (Number(current.wins) || 0) + 1;
          patch.trophies = (Number(current.trophies) || 0) + (body.mvp === true ? 60 : 40);
        }
      }
      const userClient = supaAsUser(token);
      const { data: updated, error: updErr } = await userClient
        .from('profiles')
        .update(patch)
        .eq('id', userData.user.id)
        .select('*')
        .single();
      if (updErr) return sendJson(res, 500, { error: updErr.message });
      return sendJson(res, 200, { user: publicSupaUser(updated, userData.user.email) });
    }

    const email = verifyLocalToken(token);
    if (!email) return sendJson(res, 401, { error: 'Not signed in.' });
    const record = store.users[email];
    if (typeof body.displayName === 'string') {
      const clean = body.displayName.trim().slice(0, 16);
      if (clean) record.displayName = clean;
    }
    if (body.recordMatch === true) {
      record.stats.matches += 1;
      if (body.win === true) {
        record.stats.wins += 1;
        record.stats.trophies += body.mvp === true ? 60 : 40;
      }
    }
    saveStore();
    return sendJson(res, 200, { user: publicLocalUser(record) });
  }

  if (urlPath === '/api/auth/logout' && req.method === 'POST') {
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { error: 'Auth endpoint not found.' });
}
