import type { ComponentProps, ReactNode } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from './kit.tsx';
import { useRunner, type Spec } from './Runner.tsx';

/** A button that opens the confirmation dialog for one action; it is not rendered at all when the API's catalogue does not list the action for this role. */
export function Act({ name, input, title, body, onDone, children, disabled, variant }: Omit<Spec, 'title'> & { title: string; children: ReactNode; disabled?: boolean; variant?: ComponentProps<typeof Button>['variant'] }) {
  const { can } = useAuth();
  const run = useRunner();
  if (!can(name)) return null;
  return <Button {...(variant ? { variant } : {})} disabled={disabled ?? false} onClick={() => run({ name, input, title, ...(body ? { body } : {}), ...(onDone ? { onDone } : {}) })}>{children}</Button>;
}
export const kv = (k: string, v: ReactNode) => <div key={k} className="flex justify-between gap-3 border-b border-line py-1"><span className="text-muted">{k}</span><span className="text-right font-semibold">{v}</span></div>;
