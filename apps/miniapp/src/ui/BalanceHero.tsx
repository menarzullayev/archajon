import { Coins } from '@phosphor-icons/react';
import { useI18n } from '../i18n/index.tsx';

/** The balance on the points screens (Store, Wallet; owner decision 36, Tungi sehr): a glass card, the coin in a gold glow, the number big and gold. */
export function BalanceHero({ balance, name }: { balance: number; name: string }) {
  const { t } = useI18n();
  return (
    <section data-name={name} className="glass-panel flex items-center gap-4 p-4">
      <span aria-hidden data-name={`${name}-coin`} className="gold-disc flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-accent-text">
        <Coins size={32} weight="duotone" />
      </span>
      <p data-name={`${name}-amount`} className="m-0 min-w-0 font-heading text-4xl leading-none font-black text-accent-text tabular-nums">{t('uiBalance', { n: balance })}</p>
    </section>
  );
}
