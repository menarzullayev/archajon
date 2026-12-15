import { API_BASE } from '../config.ts';
import { createApi } from './client.ts';
import { getToken } from './session.ts';

export const api = createApi({ baseUrl: API_BASE || window.location.origin, getToken });
