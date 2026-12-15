// The session token lives in memory only: a reload re-runs the initData exchange, nothing secret touches storage.
let token: string | null = null;
export const getToken = () => token;
export const setToken = (t: string | null) => { token = t; };
