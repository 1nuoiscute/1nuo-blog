'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const pug = require('pug');
const { readNow, homeData } = require('../scripts/home');
const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'garden-'));
const today = '2026-12-12';
const collection = (...items) => ({ toArray: () => items });
const locals = {
  posts: collection(),
  pages: collection({ source:'notes/lesson.md', path:'notes/lesson.html', title:'公开笔记',
    date:{ format:() => today, valueOf:() => 1 } },
    ...[{hidden:true},{password:'x'},{noindex:true},{private:true},{draft:true}].map((flags,i) =>
      ({...flags, source:'notes/' + i + '.md', path:'notes/' + i + '.html', title:'保密'})))
};
for (const url of ['/missing/', '/rate/admin/', ...Array.from({length:5}, (_,i) => '/notes/' + i + '.html')]) {
  assert.throws(() => homeData(locals, {picks:[{path:url}]}, [], today), /不可公开/);
}
const render = (name, data) => pug.renderFile(path.join(__dirname, '../themes/butterfly/layout/includes/', name + '.pug'),
  {garden_home:() => data, url_for:url => url});
try {
  const add = (date, flags) => fs.writeFileSync(path.join(dir, date + '.md'),
    '---\n' + flags + '\n---\n- 学习：<安全>\n- 项目：项目\n- 生活：生活\n- 兴趣：兴趣');
  assert.deepEqual(readNow(dir,today), []);
  add('2026-12-13','published: true');
  add('2026-12-11','published: false');
  add('2026-12-10','published: true\nprivate: true');
  add('2026-12-09','title: 未公开');
  assert.deepEqual(readNow(dir,today), []);
  for (const date of [today, '2026-01-01', '2025-12-31']) add(date,'published: true');
  const data = homeData(locals, {picks:[{path:'/notes/lesson.html', title:'长标题'.repeat(60), art:'book'}]}, readNow(dir,today), today);
  assert.equal(data.updates.length, 1);
  assert.equal(data.updates[0].kind, '笔记');
  assert.equal(data.latest.date, today);
  const journal = render('page/now',data);
  assert.equal((journal.match(/<details>/g) || []).length, 2);
  assert.ok(journal.includes('&lt;安全&gt;') && journal.includes('兴趣'));
  const picks = render('home-picks',data);
  assert.ok(!picks.includes('兴趣') && picks.includes('生活') && picks.includes('长标题'));
} finally {
  fs.rmSync(dir, {recursive:true, force:true});
}
console.log('Homepage data, visibility, one pick and Now archives passed.');
