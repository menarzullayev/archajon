// Kim bu? seed (B2): every state of anon_secrets, a guess of each kind (right, wrong, open round, closed round), synthetic people and
// synthetic group chats only (chat ids <= -9e12 are refused by the bot's Telegram guard, PR #222). Idempotent.
// Author hashes and ciphertext are made with the server's own pepper and key ring, so the API reads this data like real data.
// Run (production, after the owner's OK): node --import tsx services/api/scripts/seed-kim-bu.ts   (needs FIELD_KEYS and ANON_PEPPER)
import postgres from 'postgres';
import { encryptField, parseKeyRing, type KeyRing } from '@archajon/shared';
import { authorHashOf } from '../src/anon-guess.ts';

type Sql = postgres.Sql;

const CHAT_1 = -9_000_000_000_002_001, CHAT_2 = -9_000_000_000_002_002;
const P = { a: 9_000_000_000_001_001, b: 9_000_000_000_001_002, c: 9_000_000_000_001_003, d: 9_000_000_000_001_004 };
/** deterministic secret ids, so a second run changes nothing */
const S = (n: number) => `b1b00000-0000-4000-8000-00000000000${n}`;

export async function seedKimBu(sql: Sql, ring: KeyRing, pepper: string): Promise<void> {
  if (pepper.length < 32) throw new Error('ANON_PEPPER must be at least 32 characters');
  await sql.begin(async (tx) => {
    await tx`insert into core.users (id, first_name, language_code, is_premium) values
      (${P.a}, 'Seed Kim 1', 'uz', false), (${P.b}, 'Seed Kim 2', 'ru', false), (${P.c}, 'Seed Kim 3', 'en', false), (${P.d}, 'Seed Kim 4', 'tr', false)
      on conflict (id) do nothing`;
    await tx`insert into core.groups (chat_id, title) values (${CHAT_1}, 'Seed Kim bu 1'), (${CHAT_2}, 'Seed Kim bu 2') on conflict (chat_id) do nothing`;
    await tx`insert into core.group_members (chat_id, user_id) values
      (${CHAT_1}, ${P.a}), (${CHAT_1}, ${P.b}), (${CHAT_1}, ${P.c}), (${CHAT_2}, ${P.c}), (${CHAT_2}, ${P.d})
      on conflict (chat_id, user_id) do nothing`;

    const secret = async (n: number, chat: number, author: number, body: string, state: string, ageHours: number) => {
      const id = S(n);
      const { enc, keyId } = encryptField(ring, body, `core.anon_secrets:${id}`);
      await tx`insert into core.anon_secrets (id, chat_id, author_hash, body_enc, key_id, state, created_at)
        values (${id}, ${chat}, ${authorHashOf(pepper, chat, author)}, ${enc}, ${keyId}, ${state}, now() - make_interval(hours => ${ageHours}))
        on conflict (id) do nothing`;
    };
    await secret(1, CHAT_1, P.a, 'Men hech kimga aytmagan sirim bor', 'open', 1);       // open round: guessed right and wrong
    await secret(2, CHAT_1, P.b, 'Yozgi ta\'tilda Parijga borganman', 'open', 30);      // closed round (over 24 h): revealed
    await secret(3, CHAT_1, P.c, 'Bu sir yashirildi', 'hidden', 2);                    // hidden by a moderator
    await secret(4, CHAT_1, P.a, 'Bu sir o\'chirildi', 'removed', 3);                   // removed by a moderator
    await secret(5, CHAT_2, P.d, 'Ikkinchi guruhdagi sir', 'open', 1);                 // another group, open, no guesses yet

    const guess = (n: number, guesser: number, guessed: number) =>
      tx`insert into core.anon_secret_guesses (secret_id, guesser_id, guessed_user_id) values (${S(n)}, ${guesser}, ${guessed}) on conflict do nothing`;
    await guess(1, P.b, P.a);   // right
    await guess(1, P.c, P.b);   // wrong
    await guess(2, P.a, P.b);   // right, round over
    await guess(2, P.c, P.a);   // wrong, round over
  });
}

async function main(): Promise<void> {
  const url = process.env['DATABASE_URL'];
  const keys = process.env['FIELD_KEYS'];
  const pepper = process.env['ANON_PEPPER'];
  if (!url || !keys || !pepper) throw new Error('DATABASE_URL, FIELD_KEYS and ANON_PEPPER are required');
  const sql = postgres(url, { max: 1 });
  try {
    await seedKimBu(sql, parseKeyRing(keys), pepper);
    console.log('kim-bu seed: done');
  } finally {
    await sql.end();
  }
}

if (process.argv[1] && /seed-kim-bu\.ts$/.test(process.argv[1])) await main();
