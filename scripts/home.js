'use strict';

const fs = require('node:fs');
const path = require('node:path');
const matter = require('hexo-front-matter');
const { isPublicMetadata } = require('./metadata-policy');

function readNow(dir, today) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(file => /^\d{4}-\d\d-\d\d\.md$/.test(file))
    .sort().reverse().flatMap(file => {
      const date = file.slice(0, 10);
      const entry = matter.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      if (date > today || entry.published !== true || !isPublicMetadata(entry)) return [];
      const lines = entry._content.split(/\r?\n/).filter(line => line.trim()).map(line => {
        const match = line.match(/^- (学习|项目|兴趣|生活)[：:]\s*(.+?)\s*$/);
        if (!match) throw Error('近况格式错误 ' + file + '，请使用「- 学习：内容」');
        return { label: match[1], text: match[2] };
      });
      return lines.length ? [{ date, lines }] : [];
    });
}

function homeData(locals, config, now, today) {
  const targets = new Set();
  const updates = [];
  for (const entry of [...locals.posts.toArray(), ...locals.pages.toArray()]) {
    if (!isPublicMetadata(entry)) continue;
    const url = '/' + entry.path.replace(/index\.html$/, '');
    targets.add(url);
    const note = /^notes\/.+\.md$/.test(entry.source) && !entry.source.endsWith('/index.md');
    if (!(note || entry.source.startsWith('_posts/')) || !entry.title || !entry.date) continue;
    const date = entry.date.format('YYYY-MM-DD');
    if (date <= today) updates.push({ path: url, title: entry.title, date, time: +entry.date, kind: note ? '笔记' : '文章' });
  }
  const picks = config.picks || [];
  for (const item of [...picks, ...(config.updates || [])]) {
    if (!targets.has(item.path)) throw Error('首页链接不存在或不可公开 ' + item.path);
  }
  for (const item of config.updates || []) {
    if (item.date <= today) updates.push({ ...item, time: Date.parse(item.date + 'T00:00:00+08:00'), kind: item.kind || '功能' });
  }
  updates.sort((a,b) => b.date.localeCompare(a.date) || b.time - a.time);
  const years = new Map();
  for (const item of now.slice(1)) {
    const year = item.date.slice(0, 4);
    if (!years.has(year)) years.set(year, []);
    years.get(year).push(item);
  }
  return { picks: picks.slice(0, 3), updates: updates.slice(0, 5), latest: now[0], history: Array.from(years) };
}

if (typeof hexo !== 'undefined') {
  let data;
  hexo.extend.filter.register('before_generate', () => {
    const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    const now = readNow(path.join(hexo.base_dir, 'now'), today);
    const site = hexo.locals.toObject();
    data = homeData(site, site.data.home || {}, now, today);
  }, 100);
  hexo.extend.helper.register('garden_home', () => data);
}
module.exports = { homeData, readNow };
