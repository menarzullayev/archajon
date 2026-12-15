import { API_BASE } from '../config.ts';
import { ApiFailure } from './errors.ts';
import { getToken } from './session.ts';

// ADAPTER (API-GAPS.md #3): `PUT /v1/trees/{id}/visibility` and the `visibility` field of GET /v1/trees/{id} are not in docs/api/openapi.json on main yet
// (they are documented in the api-followups work). Until the schema is regenerated this is the only untyped call in the app;
// once the generated client has the route, replace the body of `setVisibility` with api.PUT(...) and delete this file's fetch.
export type Visibility = 'link' | 'unlisted' | 'closed';
export const VISIBILITIES: Visibility[] = ['link', 'unlisted', 'closed'];

export async function setVisibility(treeId: string, visibility: Visibility): Promise<Visibility> {
  let r: Response;
  try {
    r = await fetch(`${API_BASE || window.location.origin}/v1/trees/${treeId}/visibility`, {
      method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${getToken() ?? ''}` }, body: JSON.stringify({ visibility }),
    });
  } catch { throw new ApiFailure(0, 'NETWORK'); }
  const body = (await r.json().catch(() => ({}))) as { visibility?: string; error?: string };
  if (!r.ok) throw new ApiFailure(r.status, typeof body.error === 'string' ? body.error : 'INTERNAL');
  return VISIBILITIES.includes(body.visibility as Visibility) ? (body.visibility as Visibility) : visibility;
}
