import { LANGS } from '../src/schema.ts';
import { loadQuestions } from '../src/seed.ts';
import { reviewLang } from '../src/review.ts';

let errors = 0;
for (const lang of LANGS) {
  const qs = loadQuestions(lang);
  const fs = reviewLang(lang, qs);
  console.log(`\n## ${lang} (${qs.length} questions)\n`);
  if (!fs.length) console.log('no findings');
  else {
    console.log('| severity | kind | ids | detail |\n|---|---|---|---|');
    for (const f of fs) console.log(`| ${f.severity} | ${f.kind} | ${f.ids.join(', ')} | ${f.detail.replaceAll('|', '/')} |`);
  }
  errors += fs.filter((f) => f.severity === 'error').length;
}
console.log(`\nerrors: ${errors}`);
process.exit(errors ? 1 : 0);
