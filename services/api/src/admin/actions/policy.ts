// Country policy and age rules (G17, G10): the owner sets how a country is served; the change is audited (medium risk: the bot asks for the token).
import { z } from 'zod';
import { ApiError } from '../../errors.ts';
import { COUNTRY_MODES } from '../../policy.ts';
import { defineAction } from '../types.ts';

const Country = z.string().regex(/^[A-Z]{2}$/);
const Age = z.number().int().min(0).max(21);

export const policy = [
  // the policies and the age rules as the owner and the viewer see them (no person is named)
  defineAction({
    name: 'country.policies.list', risk: 'low', roles: ['owner', 'viewer'], input: z.strictObject({}),
    async run(c) {
      const policies = await c.sql<{ country_code: string; name_en: string; mode: string; note: string | null; updated_at: Date }[]>`
        select p.country_code, co.name_en, p.mode, p.note, p.updated_at from core.country_policies p join core.countries co on co.code = p.country_code order by p.country_code`;
      const ages = await c.sql<{ country_code: string; min_age: number; purchase_min_age: number; parental_consent_below: number | null }[]>`
        select country_code, min_age, purchase_min_age, parental_consent_below from core.age_rules order by country_code`;
      return {
        policies: policies.map((r) => ({ country: r.country_code, name: r.name_en, mode: r.mode, note: r.note, updatedAt: r.updated_at })),
        ageRules: ages.map((r) => ({ country: r.country_code, minAge: r.min_age, purchaseMinAge: r.purchase_min_age, parentalConsentBelow: r.parental_consent_below })),
      };
    },
  }),
  defineAction({
    name: 'country.policy.set', risk: 'medium', roles: ['owner'],
    input: z.strictObject({ country: Country, mode: z.enum(COUNTRY_MODES), note: z.string().trim().max(300).nullable() }),
    target: (i) => ['country', i.country],
    async run(c, i) {
      const [co] = await c.sql<{ code: string }[]>`select code from core.countries where code = ${i.country}`;
      if (!co) throw new ApiError(404, 'NOT_FOUND');
      await c.sql`insert into core.country_policies(country_code, mode, note, updated_at, updated_by) values (${i.country}, ${i.mode}, ${i.note}, now(), ${c.actor.userId})
        on conflict (country_code) do update set mode = excluded.mode, note = excluded.note, updated_at = now(), updated_by = excluded.updated_by`;
      c.audit.mode = i.mode;
      return { country: i.country, mode: i.mode };
    },
  }),
  defineAction({
    name: 'country.age_rule.set', risk: 'medium', roles: ['owner'],
    input: z.strictObject({ country: z.union([z.literal('*'), Country]), minAge: Age, purchaseMinAge: Age })
      .refine((r) => r.purchaseMinAge >= r.minAge, { message: 'purchaseMinAge must be at least minAge' }),
    target: (i) => ['age_rule', i.country],
    async run(c, i) {
      if (i.country !== '*') {
        const [co] = await c.sql<{ code: string }[]>`select code from core.countries where code = ${i.country}`;
        if (!co) throw new ApiError(404, 'NOT_FOUND');
      }
      await c.sql`insert into core.age_rules(country_code, min_age, purchase_min_age) values (${i.country}, ${i.minAge}, ${i.purchaseMinAge})
        on conflict (country_code) do update set min_age = excluded.min_age, purchase_min_age = excluded.purchase_min_age`;
      return { country: i.country, minAge: i.minAge, purchaseMinAge: i.purchaseMinAge };
    },
  }),
];
