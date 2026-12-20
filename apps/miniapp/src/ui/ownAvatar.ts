import { useMe } from '../api/hooks.ts';
import { useBoot } from '../boot.tsx';
import { telegramFirstName, telegramPhotoUrl } from '../telegram/index.ts';

/** The current person's avatar: the Telegram photo from the signed initData, unless they hid it (decision 54) or it is not known yet; the name is the account's, else Telegram's. */
export function ownAvatar(initData: string | null, me: { firstName?: string | undefined; hidePhoto?: boolean | undefined } | undefined): { photo: string | null; name: string } {
  const name = me?.firstName?.trim() || telegramFirstName(initData) || '';
  return { photo: me && !me.hidePhoto ? telegramPhotoUrl(initData) : null, name };
}

export function useOwnAvatar(): { photo: string | null; name: string } {
  const { launch } = useBoot();
  const me = useMe(true);
  return ownAvatar(launch.initData, me.data);
}
