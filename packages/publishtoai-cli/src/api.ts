import { irlApiUrl, requireApiKey, storeUploadApiUrl, storeStatusApiUrl } from './config.js';
import type { ValidateResult } from './validate-local.js';

export type VerifyDomainResponse = {
  verified?: boolean;
  trustTier?: string;
  reason?: string;
  message?: string;
  error?: string;
  irlUrl?: string;
};

export type PublishSurfaceNarrative = {
  liveRightNow?: string;
  web4Page?: { url?: string; label?: string; description?: string };
  traditionalWebPage?: { url?: string; label?: string; description?: string };
  llmsTxt?: { url?: string; label?: string; description?: string };
  mcpJson?: { url?: string; label?: string; description?: string };
  openapiJson?: { url?: string; label?: string; description?: string };
  merchantApi?: { url?: string; label?: string; description?: string };
};

export type PublishResponse = {
  indexed?: boolean;
  url?: string;
  irlUrl?: string;
  urlLabel?: string;
  urlDescription?: string;
  irlUrlLabel?: string;
  irlUrlDescription?: string;
  surfaceNarrative?: PublishSurfaceNarrative;
  entityScore?: number;
  slug?: string;
  pageId?: string;
  vcap?: Record<string, boolean>;
  searchUrl?: string;
  surfaces?: {
    llmsTxt?: string;
    mcpJson?: string;
    openapiJson?: string;
  };
  visibility?: {
    bigSearchEligible?: boolean;
    indexNow?: string;
    googleIndexing?: string;
  };
  error?: string;
  details?: unknown;
  suggestions?: string[];
};

export type StatusResponse = {
  slug?: string;
  indexed?: boolean;
  url?: string;
  irlUrl?: string;
  entityScore?: number;
  name?: string;
  status?: string;
  surfaces?: {
    llmsTxt?: string;
    mcpJson?: string;
    openapiJson?: string;
  };
  updatedAt?: unknown;
  error?: string;
};

export type CheckResponse = {
  slug?: string;
  url?: string;
  indexed?: boolean;
  irlUrl?: string;
  entityScore?: number;
  readiness?: string;
  hint?: string;
  error?: string;
};

export type RemoteValidateResponse = {
  valid: boolean;
  entityScore?: number;
  vcap?: Record<string, boolean>;
  errors?: unknown;
};

async function parseJson<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

export async function remoteValidate(page: unknown): Promise<RemoteValidateResponse> {
  const res = await fetch(irlApiUrl('/validate'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(page),
  });
  return parseJson<RemoteValidateResponse>(res);
}

export async function publishPage(
  page: unknown,
  apiKey: string,
): Promise<{ status: number; data: PublishResponse }> {
  const res = await fetch(irlApiUrl('/publish'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
    },
    body: JSON.stringify(page),
  });
  return { status: res.status, data: await parseJson<PublishResponse>(res) };
}

export async function getStatus(slug: string): Promise<{ status: number; data: StatusResponse }> {
  const res = await fetch(irlApiUrl(`/${encodeURIComponent(slug)}`));
  return { status: res.status, data: await parseJson<StatusResponse>(res) };
}

export async function checkReadiness(
  query: { slug?: string; url?: string },
): Promise<{ status: number; data: CheckResponse }> {
  const params = new URLSearchParams();
  if (query.slug) params.set('slug', query.slug);
  if (query.url) params.set('url', query.url);
  const res = await fetch(`${irlApiUrl('/check')}?${params.toString()}`);
  return { status: res.status, data: await parseJson<CheckResponse>(res) };
}

export async function verifyDomain(
  slug: string,
  domain: string,
  apiKey: string,
): Promise<{ status: number; data: VerifyDomainResponse }> {
  const res = await fetch(irlApiUrl('/verify'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
    },
    body: JSON.stringify({ slug, domain }),
  });
  return { status: res.status, data: await parseJson<VerifyDomainResponse>(res) };
}

/** Side-effect-free API key check: invalid body → 400 means key accepted. */
export async function verifyApiKey(apiKey: string): Promise<'valid' | 'invalid' | 'missing'> {
  const res = await fetch(irlApiUrl('/publish'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
    },
    body: JSON.stringify({}),
  });
  if (res.status === 401 || res.status === 403) return 'invalid';
  return 'valid';
}

export function mapValidateToRemote(data: RemoteValidateResponse): ValidateResult {
  if (!data.valid) return { valid: false, errors: data.errors };
  return {
    valid: true,
    entityScore: data.entityScore,
    vcap: data.vcap as ValidateResult['vcap'],
  };
}

export function getApiKeyOrExit(): string {
  return requireApiKey();
}

export type StoreUploadSession = {
  ok?: boolean;
  slug?: string;
  version?: string;
  uploadUrl?: string;
  storeUrl?: string;
  statusUrl?: string;
  error?: string;
  hint?: string;
  note?: string;
};

export type StoreHostedStatus = {
  ok?: boolean;
  slug?: string;
  version?: string | null;
  provisionStatus?: string;
  checkStatus?: string;
  checkReport?: string | null;
  provisionError?: string | null;
  hostedUrl?: string | null;
  storeUrl?: string;
  ready?: boolean;
  error?: string;
  hint?: string;
};

export async function createStoreUploadSession(
  body: {
    slug: string;
    title: string;
    version?: string;
    backendOrigin?: string;
    blurb?: string;
    iconUrl?: string;
    coverUrl?: string;
  },
  apiKey: string,
): Promise<StoreUploadSession> {
  const res = await fetch(storeUploadApiUrl(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
    },
    body: JSON.stringify(body),
  });
  const data = await parseJson<StoreUploadSession>(res);
  if (!res.ok) {
    return {
      ...data,
      ok: false,
      error: data.error || `HTTP ${res.status}`,
    };
  }
  return { ...data, ok: true };
}

export async function putStoreBuild(
  uploadUrl: string,
  bytes: Buffer,
): Promise<{ ok: boolean; status: number; error?: string }> {
  const res = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/zip' },
    body: new Uint8Array(bytes),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    return { ok: false, status: res.status, error: text.slice(0, 200) || `HTTP ${res.status}` };
  }
  return { ok: true, status: res.status };
}

export async function getStoreHostedStatus(
  slug: string,
  apiKey: string,
): Promise<StoreHostedStatus> {
  const url = `${storeStatusApiUrl()}?slug=${encodeURIComponent(slug)}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: { 'x-api-key': apiKey },
  });
  const data = await parseJson<StoreHostedStatus>(res);
  if (!res.ok) {
    return { ...data, error: data.error || `HTTP ${res.status}` };
  }
  return data;
}
