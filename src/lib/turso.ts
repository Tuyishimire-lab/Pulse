import { createClient, type Client, type InValue, type ResultSet } from '@libsql/client/web';

const globalForTurso = globalThis as typeof globalThis & {
  __pulseTursoClient?: Client | null;
  __pulseTursoUrl?: string;
};

function getNormalizedTursoUrl(): string {
  const raw = (process.env.TURSO_DATABASE_URL || '').trim();
  if (!raw) return '';
  if (raw.startsWith('libsql://')) {
    return raw.replace(/^libsql:\/\//, 'https://');
  }
  return raw;
}

function isValidTursoUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isTursoConfigured(): boolean {
  const url = getNormalizedTursoUrl();
  const token = (process.env.TURSO_AUTH_TOKEN || '').trim();
  return Boolean(url && token && isValidTursoUrl(url));
}

export function getTurso(): Client | null {
  if (!isTursoConfigured()) {
    return null;
  }

  const url = getNormalizedTursoUrl();
  const authToken = (process.env.TURSO_AUTH_TOKEN || '').trim();

  if (globalForTurso.__pulseTursoClient && globalForTurso.__pulseTursoUrl === url) {
    return globalForTurso.__pulseTursoClient;
  }

  try {
    const client = createClient({
      url,
      authToken,
    });
    globalForTurso.__pulseTursoClient = client;
    globalForTurso.__pulseTursoUrl = url;
    return client;
  } catch (err) {
    console.warn('[turso] Failed to create client:', err);
    return null;
  }
}

export function rowsToObjects<T = Record<string, unknown>>(rs: ResultSet): T[] {
  const cols = rs.columns;
  return rs.rows.map((row) => {
    const obj: Record<string, unknown> = {};
    for (let i = 0; i < cols.length; i++) {
      obj[cols[i]] = row[i];
    }
    return obj as T;
  });
}

export function rowToObject<T = Record<string, unknown>>(rs: ResultSet): T | null {
  if (!rs.rows || rs.rows.length === 0) return null;
  const cols = rs.columns;
  const row = rs.rows[0];
  const obj: Record<string, unknown> = {};
  for (let i = 0; i < cols.length; i++) {
    obj[cols[i]] = row[i];
  }
  return obj as T;
}

export function parseJsonField<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    if (!val.trim()) return fallback;
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  if (typeof val === 'object') {
    return val as T;
  }
  return fallback;
}

export async function executeWithTimeout(
  sql: string,
  args?: InValue[],
  timeoutMs = 2500
): Promise<ResultSet | null> {
  const client = getTurso();
  if (!client) return null;

  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const timeoutPromise = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), timeoutMs);
    });
    const queryPromise = client.execute({ sql, args: args ?? [] }).catch((err) => {
      console.warn('[turso] Query failed:', err instanceof Error ? err.message : err);
      return null;
    });
    return await Promise.race([queryPromise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

