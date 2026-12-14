import postgres from 'postgres';

export type Sql = postgres.Sql;

/** bigint columns (Telegram ids, counts) arrive as JS numbers: ids stay below 2^52. */
export function connect(url: string, max = 10): Sql {
  return postgres(url, {
    max,
    onnotice: () => {},
    types: { bigint: { to: 20, from: [20], serialize: (x: unknown) => String(x), parse: (x: string) => Number(x) } },
  });
}
