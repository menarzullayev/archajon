// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { translate } from '../i18n/translate.ts';
import { Named } from './Named.tsx';

describe('Named (idea 45)', () => {
  it('marks the name, keeps the suffix next to it, and a name with a dot gets the hyphen', () => {
    const text = translate('uz', 'uiShareText', { name: 'narzullayev.me' });
    expect(text.startsWith('narzullayev.me-ning archasi')).toBe(true);
    const { container } = render(<p><Named text={text} names={['narzullayev.me']} /></p>);
    expect([...container.querySelectorAll('bdi.name-mark')].map((e) => e.textContent)).toEqual(['narzullayev.me']);
    expect(container.textContent).toBe(text);
  });
  it('a name with characters of a pattern is matched literally; no name leaves the text as it is', () => {
    const { container } = render(<p><Named text="Salom, a.b+c (x)!" names={['a.b+c (x)']} /></p>);
    expect(container.querySelector('bdi')!.textContent).toBe('a.b+c (x)');
    expect(render(<p><Named text="Salom" names={[null, '']} /></p>).container.querySelector('bdi')).toBeNull();
  });
});
