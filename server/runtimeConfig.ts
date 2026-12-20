import { getSingleRecord, upsertRecords } from './backendAdapter.ts';

export type RuntimeAiProvider = 'gemini' | 'openai' | 'openrouter' | 'custom';

export interface RuntimeAiConfig {
  provider: RuntimeAiProvider;
  apiKey: string;
  baseUrl: string;
  model: string;
  updatedAt?: string;
}

export interface RuntimeConfig {
  firebaseEnabled: boolean;
  ai: RuntimeAiConfig | null;
}

export interface PublicRuntimeAiSummary {
  provider: RuntimeAiProvider | null;
  baseUrl: string;
  model: string;
  apiKeySet: boolean;
  updatedAt?: string;
}

const META_COLLECTION = '_system_meta';
const RUNTIME_DOC_ID = 'runtime_config';
const CACHE_TTL_MS = 5000;

let cache: { at: number; value: RuntimeConfig } | null = null;

function envFirebaseOverride(): boolean | null {
  const raw = (process.env.FIREBASE_ENABLED || '').trim().toLowerCase();
  if (raw === 'false' || raw === '0' || raw === 'off') return false;
  if (raw === 'true' || raw === '1' || raw === 'on') return true;
  return null;
}

function isRuntimeAiProvider(value: unknown): value is RuntimeAiProvider {
  return value === 'gemini' || value === 'openai' || value === 'openrouter' || value === 'custom';
}

function normalizeAi(raw: unknown): RuntimeAiConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!isRuntimeAiProvider(obj.provider)) return null;
  return {
    provider: obj.provider,
    apiKey: typeof obj.apiKey === 'string' ? obj.apiKey : '',
    baseUrl: typeof obj.baseUrl === 'string' ? obj.baseUrl : '',
    model: typeof obj.model === 'string' ? obj.model : '',
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : undefined,
  };
}

/**
 * Reads the server-side runtime settings (Firebase switch + AI API credentials).
 * The FIREBASE_ENABLED environment variable always wins over the stored value
 * so an operator can always recover from the hosting panel.
 */
export async function getRuntimeConfig(force = false): Promise<RuntimeConfig> {
  const envOverride = envFirebaseOverride();
  if (cache && !force && envOverride === null && Date.now() - cache.at < CACHE_TTL_MS) {
    return cache.value;
  }

  let value: RuntimeConfig = {
    firebaseEnabled: envOverride === null ? true : envOverride,
    ai: null,
  };

  try {
    const rec = await getSingleRecord(META_COLLECTION, RUNTIME_DOC_ID);
    if (rec?.data) {
      const storedFirebase =
        typeof rec.data.firebaseEnabled === 'boolean' ? rec.data.firebaseEnabled : true;
      value = {
        firebaseEnabled: envOverride === null ? storedFirebase : envOverride,
        ai: normalizeAi(rec.data.ai),
      };
    }
  } catch {
    // Independent backend unavailable: keep safe defaults.
  }

  if (envOverride === null) {
    cache = { at: Date.now(), value };
  }
  return value;
}

export function maskRuntimeAi(ai: RuntimeAiConfig | null): PublicRuntimeAiSummary {
  return {
    provider: ai?.provider || null,
    baseUrl: ai?.baseUrl || '',
    model: ai?.model || '',
    apiKeySet: Boolean(ai?.apiKey),
    updatedAt: ai?.updatedAt,
  };
}

async function persistRuntimeConfig(next: RuntimeConfig): Promise<RuntimeConfig> {
  await upsertRecords(META_COLLECTION, [
    {
      id: RUNTIME_DOC_ID,
      data: {
        firebaseEnabled: next.firebaseEnabled,
        ai: next.ai,
        updatedAt: new Date().toISOString(),
      },
    },
  ]);
  cache = { at: Date.now(), value: next };
  return next;
}

export async function saveRuntimeFirebaseEnabled(enabled: boolean): Promise<RuntimeConfig> {
  const current = await getRuntimeConfig(true);
  return persistRuntimeConfig({ ...current, firebaseEnabled: enabled });
}

export async function saveRuntimeAiConfig(input: {
  provider: RuntimeAiProvider;
  apiKey: string;
  baseUrl: string;
  model: string;
}): Promise<RuntimeConfig> {
  const current = await getRuntimeConfig(true);
  const next: RuntimeConfig = {
    ...current,
    ai: {
      provider: input.provider,
      apiKey: input.apiKey.trim(),
      baseUrl: input.baseUrl.trim().replace(/\/+$/, ''),
      model: input.model.trim(),
      updatedAt: new Date().toISOString(),
    },
  };
  return persistRuntimeConfig(next);
}
