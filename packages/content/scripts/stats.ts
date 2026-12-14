import { LANGS, TOPICS } from '../src/schema.ts';
import { loadQuestions } from '../src/seed.ts';

for (const lang of LANGS) {
  const qs = loadQuestions(lang);
  const per = TOPICS.map((t) => `${t}=${qs.filter((q) => q.topic === t).length}`).join(' ');
  console.log(`${lang}: total=${qs.length} | ${per}`);
}
