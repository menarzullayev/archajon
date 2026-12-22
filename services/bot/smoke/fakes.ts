import { GiftError, LettersError, type ApiPort, type LedgerPort, type LettersApi, type TreeSummary } from '../src/ports.js';

/** The smoke test talks to the real Telegram only; ledger and API stay fake so no money or game data is touched. */
export class FakeLedgerForSmoke implements LedgerPort {
  async preCheckout() { return { ok: false as const, error: 'smoke test' }; }
  async paid() { return { duplicate: true }; }
}
export class FakeApiForSmoke implements ApiPort {
  async linkChannel(_channelId: number, _ownerId: number) { return { error: 'FAILED' as const }; }
  /** one known tree for the deep-link scenario */
  constructor(private tree?: TreeSummary & { ownerId: number }) {}
  async maintenance() { return false; }
  async getTreeByOwner() { return null; }
  async getTree(id: string) { return this.tree && this.tree.treeId === id ? this.tree : null; }
  async confirmMember() {}
  async userStatus() { return { exists: false, banned: false, language: null, notificationsOn: true }; }
  async setLanguage() { return false; }
  async setNotifications() { return false; }
  async setFriendMode() { return false; }
  async recordSource() { return false; }
  async playersCount() { return 0; }
  async track() {}
  gifts = { reply: async () => { throw new GiftError(404, 'NOT_FOUND'); } };
  letters: LettersApi = {
    status: async () => { throw new LettersError(404, 'NO_ACCOUNT'); }, inbox: async () => [], sent: async () => [], targets: async () => ({ targets: [], ownTreeId: null }),
    write: async () => { throw new LettersError(404, 'NO_ACCOUNT'); }, unlock: async () => { throw new LettersError(404, 'NO_ACCOUNT'); }, unlockAll: async () => { throw new LettersError(404, 'NO_ACCOUNT'); },
    invoice: async () => { throw new LettersError(404, 'NO_ACCOUNT'); }, block: async () => {}, remove: async () => {},
    linkCreate: async () => { throw new LettersError(404, 'NO_ACCOUNT'); }, greetingLookOn: async () => false, linkClaim: async () => { throw new LettersError(404, 'LINK_NOT_FOUND'); }, greetingReminder: async () => { throw new LettersError(404, 'NOT_FOUND'); }, linkList: async () => ({ received: [], sent: [] }),
    gate: async () => ({ consented: true, band: '18plus', ageOk: true }), consent: async () => {}, age: async () => 'ok',
    linkUnlock: async () => { throw new LettersError(404, 'NOT_FOUND'); }, linkBlock: async () => {}, linkReport: async () => {}, linkInvoice: async () => { throw new LettersError(404, 'NOT_FOUND'); }, linkDelete: async () => {},
  };
}
