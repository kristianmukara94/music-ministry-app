// The website routes the app uses, one function each. Plans are pushed with plan-save (version-checked, per plan) and created with plan-create;
// plan-sync-push is a laptop-only route and is never called from here.
import { request, requestRaw } from './client';
import type {
  HealthResponse,
  LoginResponse,
  MeResponse,
  PlanCreateResponse,
  PlanSaveResponse,
  PullPage,
  ServerPlan,
  SongsListResponse,
  SongUsageResponse,
} from './types';
import { credentialFromLogin, TOKEN_REQUEST, type SessionCredential } from '../auth/transport';
import type { CreateBody, SavePayload } from '@apccmma/web/plan-model.js';

export const HEALTH_TIMEOUT_MS = 5_000;

export const getHealth = () => request<HealthResponse>('health', { timeoutMs: HEALTH_TIMEOUT_MS });

export interface LoginInput {
  username: string;
  password: string;
  churchCode?: string;
  remember: boolean;
}

export interface LoginResult extends LoginResponse {
  credential: SessionCredential | null;
}

/** Signs in. Never retried: a retry could count as a second wrong password and lock the account sooner. */
export async function login(input: LoginInput): Promise<LoginResult> {
  const body = {
    username: input.username.trim(),
    password: input.password,
    ...(input.churchCode ? { churchCode: input.churchCode } : {}),
    // Only a literal true lengthens the session to 30 days (server REMEMBER_DAYS).
    ...(input.remember ? { remember: true } : {}),
    ...TOKEN_REQUEST,
  };
  const { data, headers } = await requestRaw<LoginResponse>('login', { method: 'POST', body });
  return { ...data, credential: credentialFromLogin(data, headers.get('set-cookie')) };
}

export const logout = (credential: SessionCredential | null) =>
  request<{ ok: boolean }>('logout', { method: 'POST', credential, timeoutMs: 8_000 });

export const getMe = (credential: SessionCredential | null) => request<MeResponse>('me', { credential });

export const changePassword = (credential: SessionCredential | null, currentPassword: string, newPassword: string) =>
  request<{ ok: boolean }>('change-password', { method: 'POST', credential, body: { currentPassword, newPassword } });

export const pullPlans = (credential: SessionCredential | null, cursor: string | null) =>
  request<PullPage>('plan-sync-pull', { credential, query: { cursor: cursor ?? undefined } });

/** One plan with its items. 404 when this church has no such plan, or it was deleted. */
export const getPlan = (credential: SessionCredential | null, id: string) => request<{ plan: ServerPlan }>('plan-get', { credential, query: { id } });

export const listSongs = (credential: SessionCredential | null) => request<SongsListResponse>('songs-list', { credential });

export const songUsage = (credential: SessionCredential | null) => request<SongUsageResponse>('song-usage', { credential });

export const savePlan = (credential: SessionCredential | null, payload: SavePayload) =>
  request<PlanSaveResponse>('plan-save', { method: 'POST', credential, body: payload });

export const createPlan = (credential: SessionCredential | null, body: CreateBody) =>
  request<PlanCreateResponse>('plan-create', { method: 'POST', credential, body });

export const deletePlan = (credential: SessionCredential | null, id: string) =>
  request<{ id: string; deleted: true; updatedAt: string }>('plan-delete', { method: 'POST', credential, body: { id } });
