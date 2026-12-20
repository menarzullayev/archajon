/** P0 2026-12-20: a production build without VITE_BOT_USERNAME shipped t.me links with an empty bot name (no tree share, dead bot links). The build fails instead. */
export function assertBotUsername(mode: string, env: Record<string, string | undefined>): void {
  if (mode !== 'production') return;   // dev and test builds may run without a bot
  const name = env.VITE_BOT_USERNAME?.trim() ?? '';
  if (!/^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(name)) {
    throw new Error(`VITE_BOT_USERNAME is "${name}": set the bot's @username (without @) in the build environment (deploy: bot.env) before a production build`);
  }
}
