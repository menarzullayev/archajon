import type { ApiPort, LedgerPort } from '../src/ports.js';

/** The smoke test talks to the real Telegram only; ledger and API stay fake so no money or game data is touched. */
export class FakeLedgerForSmoke implements LedgerPort {
  async preCheckout() { return { ok: false as const, error: 'smoke test' }; }
  async paid() { return { duplicate: true }; }
}
export class FakeApiForSmoke implements ApiPort {
  async getTreeByOwner() { return null; }
  async getTree() { return null; }
  async confirmMember() {}
  async userStatus() { return { exists: false, banned: false, language: null, notificationsOn: true }; }
  async setLanguage() { return false; }
  async setNotifications() { return false; }
  async track() {}
}
