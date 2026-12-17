import type { WebEnv } from '@damdipedia/shared';
import type { AppSupabaseClient } from './supabase';

/**
 * The connector for Claude (spec 9), as the app sees it: the consent asked by the OAuth server of
 * Supabase Auth when Claude signs in, and the accesses given, which the settings can remove.
 */

export interface ConsentRequest {
  authorizationId: string;
  clientName: string;
  /** Where the answer goes: shown so that a request from another site is noticed. */
  redirectUri: string;
}

/** An access given to an OAuth client (Claude). */
export interface ConnectorGrant {
  clientId: string;
  clientName: string;
  grantedAt: string;
}

export interface ConnectorClient {
  /** The address to give Claude: the connector of the `api` Worker. */
  readonly url: string;
  /** The request to consent to, or where to go back at once when consent was given before. */
  consentRequest: (authorizationId: string) => Promise<ConsentRequest | { redirectUrl: string }>;
  /** Approves or denies: returns where to send the browser back (Claude). */
  decide: (authorizationId: string, approve: boolean) => Promise<string>;
  listGrants: () => Promise<ConnectorGrant[]>;
  revokeGrant: (clientId: string) => Promise<void>;
  /** Leaves the app for Claude. */
  leave: (url: string) => void;
}

function unwrap<T>(result: { data: T | null; error: Error | null }): T {
  if (result.error) throw result.error;
  if (result.data === null) throw new Error('Réponse vide');
  return result.data;
}

export function createConnectorClient(env: WebEnv, supabase: AppSupabaseClient): ConnectorClient {
  const { oauth } = supabase.auth;
  return {
    url: `${env.VITE_API_URL.replace(/\/+$/, '')}/mcp`,
    async consentRequest(authorizationId) {
      const data = unwrap(await oauth.getAuthorizationDetails(authorizationId));
      if (!('authorization_id' in data)) return { redirectUrl: data.redirect_url };
      return {
        authorizationId: data.authorization_id,
        clientName: data.client.name,
        redirectUri: data.redirect_uri,
      };
    },
    async decide(authorizationId, approve) {
      const options = { skipBrowserRedirect: true };
      const result = approve
        ? await oauth.approveAuthorization(authorizationId, options)
        : await oauth.denyAuthorization(authorizationId, options);
      return unwrap(result).redirect_url;
    },
    async listGrants() {
      return unwrap(await oauth.listGrants()).map((grant) => ({
        clientId: grant.client.id,
        clientName: grant.client.name,
        grantedAt: grant.granted_at,
      }));
    },
    async revokeGrant(clientId) {
      const { error } = await oauth.revokeGrant({ clientId });
      if (error) throw error;
    },
    leave(url) {
      window.location.assign(url);
    },
  };
}
