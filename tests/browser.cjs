// Run against a local preview or the deployed site. Leaderboard traffic is mocked;
// no scores or admin records are written to production.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = process.env.TEST_URL || 'http://127.0.0.1:4000';
const attractions = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../source/rate/rate_data.json'), 'utf8')).attractions;
const attractionCount = attractions.length;
const mappedCount = attractions.filter(item => item.coordinates && Number.isFinite(item.coordinates.lat) && Number.isFinite(item.coordinates.lng)).length;
const mapSuccessText = `已在腾讯地图标记 ${mappedCount} / ${attractionCount}`;
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Browser tests only run on loopback, never production');
let checks = 0;
function check(value, message) { assert(value, message); checks++; console.log('PASS', message); }
const octoberUpdate = '/2026/10/20/site-update-2026-10-20/';
const mayUpdate = '/2026/05/21/site-update-2026-05-21/';
const siteCategory = '/categories/' + encodeURIComponent('建站经历') + '/';
const updatesTag = '/tags/' + encodeURIComponent('更新') + '/';

async function checkReturnToList(page, list, article, width, { revisit = false } = {}) {
  const listUrl = page.url();
  const link = page.locator(list + ' a.article-sort-item-title[href="' + article + '"]');
  await link.evaluate(el => el.scrollIntoView({ block:'center', behavior:'instant' }));
  const position = await page.evaluate(() => scrollY);
  check(position > 40, `${width}px ${list} test starts below the top of its list`);
  await link.click();
  await page.waitForURL('**' + article);
  await page.locator('#article-container').waitFor();
  await page.evaluate(() => scrollTo({ top:0, behavior:'instant' }));

  const returnToList = async () => {
    await page.goBack();
    await page.waitForURL(listUrl);
    await link.waitFor();
    await page.waitForFunction(y => Math.abs(scrollY - y) < 64, position, { timeout:5000 });
    check(await link.evaluate(el => {
      const bounds = el.getBoundingClientRect();
      return window.readingNavigationTest && bounds.top >= 0 && bounds.bottom <= innerHeight;
    }), `${width}px returns to the same ${list} entry without a full reload`);
  };

  await returnToList();
  if (revisit) {
    await page.goForward();
    await page.waitForURL('**' + article);
    await page.locator('#article-container').waitFor();
    await returnToList();
  }
}

async function checkProjects(context, errors) {
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({width:1440, height:980});
  await page.goto(base + '/');
  const more = page.locator('#nav.show .menus_item').filter({has:page.locator('a[href="/projects/"]')});
  check((await more.locator('.group').innerText()).trim() === '更多' &&
    !await page.locator('.garden-updates a[href="/projects/"]').count(), 'projects only advertised under More');
  await more.hover();
  await more.locator('a[href="/projects/"]').click();
  const gallery = page.locator('.showroom');
  await gallery.waitFor();
  const articles = gallery.locator('article');
  const total = await articles.count();
  check(total >= 9 && await gallery.locator('article svg').count() === total, 'each project has an illustration');
  check(!await page.locator('.nuo-content-tools').count(), 'project gallery skips article toolbar');
  const urls = await gallery.locator('a').evaluateAll(links => links.map(a => a.getAttribute('href')));
  for (const url of new Set(urls)) {
    if (url.startsWith('/')) {
      check((await context.request.get(base + url)).ok(), 'project link opens ' + url);
    } else {
      check(/^https:\/\/github\.com\/[a-zA-Z0-9._/-]+$/.test(url), 'valid GitHub link');
    }
  }
  for (const width of [1440,768,375,320]) {
    await page.setViewportSize({width, height:980});
    await page.evaluate(dark => document.documentElement.dataset.theme = dark ? 'dark' : 'light', width === 375);
    await page.evaluate(() => scrollTo({top:0,behavior:'instant'}));
    await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect.getTiming().iterations === 1).map(a => a.finished.catch(()=>{}))));
    if (process.env.PROJECT_PREVIEW) await page.screenshot({path:process.env.PROJECT_PREVIEW + width + '.png', animations:'disabled'});
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll('.showroom article')].every(el => el.scrollWidth <= el.clientWidth)),
      width + 'px project cards fit');
    check(await gallery.locator('label').evaluateAll(labels => new Set(labels.map(label => label.offsetTop)).size === 1), width + 'px filters use one row');
    const [hero, a, b] = await articles.evaluateAll(items => items.map(item => item.getBoundingClientRect()));
    check(width <= 700 ? a.y < b.y : hero.width > a.width && a.y === b.y, width + 'px project grid');
  }
  await gallery.locator('input[value=all]').focus();
  await page.keyboard.press('ArrowRight');
  check(await gallery.locator('article:visible').count() === 2, 'keyboard selects hardware');
  for (const group of ['math','tools','web','all']) {
    await gallery.locator('label').filter({has:page.locator('input[value=' + group + ']')}).click();
    const visible = await gallery.locator('article:visible').evaluateAll(items => items.map(el => el.dataset.field));
    check(visible.length && (group === 'all' ? visible.length === total : visible.every(field => field === group)), 'filter ' + group);
  }
  await gallery.locator('#travel a[href="/rate/"]').click();
  await page.waitForURL('**/rate/');
  await page.goBack();
  await gallery.waitFor();
  check(await gallery.locator('article:visible').count() === total, 'project gallery works after Back');
  await page.close();
}

async function checkGarden(context) {
  const page = await context.newPage();
  const config = require('js-yaml').load(fs.readFileSync(path.resolve(__dirname, '../source/_data/home.yml'), 'utf8'));
  const count = Math.min(3, config.picks?.length || 0);
  for (const width of [1440, 768, 375]) {
    await page.setViewportSize({ width, height:900 });
    await page.goto(base + '/');
    await page.locator('#nav.show').waitFor();
    const garden = page.locator('.garden-home');
    const links = page.locator('.garden-picks a');
    check(await links.count() === count && await page.locator('.garden-updates a').count() === 5,
      width + 'px shows featured destinations and five recent updates');
    const bounds = await garden.boundingBox();
    if (count > 1) {
      const [first, next] = await links.evaluateAll(items => items.map(a => a.getBoundingClientRect()));
      check(width > 700 ? first.y === next.y : first.y < next.y, width + 'px uses the expected picks layout');
    }
    check(bounds.height <= 420 && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      width + 'px compact homepage fits');
    if (width === 1440) {
      const routes = await page.locator('#nav .menus_items a, .garden-home a, .garden-updates a')
        .evaluateAll(links => links.map(link => link.getAttribute('href')).filter(path => path.startsWith('/')));
      for (const path of new Set(routes)) {
        const response = await context.request.get(base + path);
        check(response.ok(), 'navigation resolves ' + path);
      }
    }
    for (const mode of ['light','dark']) {
      await page.evaluate(mode => document.documentElement.dataset.theme = mode, mode);
      check(await garden.evaluate(el => [...el.querySelectorAll('a')].every(a => a.scrollWidth <= a.clientWidth)), mode + ' picks fit');
      if (process.env.HOME_PREVIEW && bounds.height) await garden.screenshot({path:process.env.HOME_PREVIEW + width + mode + '.png', animations:'disabled'});
    }
  }
  await page.setViewportSize({width:1440,height:900});
  await page.goto(base + '/page/2/');
  check(!await page.locator('.garden-home, .garden-updates').count() && await page.locator('.recent-post-item').count() > 0, 'homepage extras stay off page two');
  await page.goto(base + '/');
  await page.locator('#nav .menus_item').filter({has:page.locator('a[href="/now/"]')}).hover();
  await page.locator('#nav a[href="/now/"]').click();
  await page.locator('.garden-journal').waitFor();
  check(await page.locator('.garden-journal a[href="/archives/"], .garden-entry').count() > 0, 'Now has entries or an archive link');
  await page.close();
}

async function checkArchiveNavigation(context, errors) {
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  try {
    await page.setViewportSize({ width:1440, height:900 });
    await page.goto(base + '/');
    await page.locator('#nav.show').waitFor();
    const desktopMin = await page.evaluate(() => {
      const nav = document.getElementById('nav');
      const items = [...document.getElementById('blog-info').children, ...document.getElementById('menus').children];
      return Math.max(769, items.reduce((width, item) => width + item.offsetWidth, 0) + 120 + innerWidth - nav.offsetWidth);
    });
    const viewports = [
      {width:1440, compact:false},
      {width:desktopMin+4, compact:false, keyboard:true},
      {width:Math.max(768, desktopMin-4), compact:true},
      {width:360, compact:true}
    ];
    for (const {width, compact, keyboard} of viewports) {
      await page.setViewportSize({ width, height:900 });
      await page.goto(base + '/');
      await page.locator('#nav.show').waitFor();
      await page.evaluate(() => { window.readingNavigationTest = true; });
      const toggle = page.locator('#toggle-menu');
      check(await toggle.isVisible() === compact, `${width}px uses the expected navigation layout`);
      const menu = page.locator(compact ? '#sidebar-menus' : '#nav');
      const labels = await menu.locator('.menus_items > .menus_item > .site-page').allTextContents();
      check(labels.map(label => label.trim()).join('、') === (compact ? '' : '主页、') + '文章、探索、生活、讨论、更多、账号' &&
        await menu.locator('a[href="/link/"]').count() === 1, width + 'px keeps navigation order and friend links');
      const train = page.locator('#blog-info a[href="https://www.travellings.cn/go.html"]');
      check(await train.isVisible() && (await train.innerText()).trim() === '开往' &&
        await train.evaluate(el => el.getBoundingClientRect().right <= el.parentElement.getBoundingClientRect().right),
        width + 'px exposes Travelling without opening a menu');
      check(await page.locator('#blog-info .nav-site-title[href="/"]').count() === 1 &&
        await menu.locator('.menus_item:has(.group > span:text-is("文章")) .menus_item_child a[href="/notes/"], .menus_item_child a[href="/rate/"], .menus_item_child a[href="/now/"]').count() === 3,
        width + 'px keeps home, notes, reviews and Now accessible');
      if (!compact) check(await page.locator('#menus').evaluate(el => el.offsetWidth < 580), 'compact navigation width');
      if (!compact) check(await page.locator('#nav-home span').evaluate(home => {
        const article = document.querySelector('#nav .menus_item .group span');
        return Math.abs(home.getBoundingClientRect().top - article.getBoundingClientRect().top) < 1;
      }), 'Home and Articles share a baseline');
      const archive = menu.locator('a[href="/archives/"]');
      const desktopGroup = menu.locator('.menus_item', { has:page.locator('a[href="/archives/"]') }).locator('.site-page.group');
      check(await archive.count() === 1, `${width}px has a single archive link in its navigation`);
      if (compact) {
        await toggle.click();
        await archive.click();
      } else if (keyboard) {
        await menu.locator('#search-button > .search').focus();
        await page.keyboard.press('Tab');
        check(await page.locator('#nav-home[href="/"]').evaluate(el => document.activeElement === el), 'Tab reaches home after search');
        await page.keyboard.press('Tab');
        check(await desktopGroup.evaluate(el => document.activeElement === el), 'keyboard focus opens the desktop collection menu');
        await page.keyboard.press('Tab');
        check(await archive.evaluate(el => document.activeElement === el), 'Tab reaches the archive link');
        check(await archive.evaluate(el => {
          const bounds = el.closest('ul').getBoundingClientRect();
          return bounds.left >= 0 && bounds.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth;
        }), 'archive submenu fits at the desktop navigation breakpoint');
        await page.keyboard.press('Enter');
      } else {
        await desktopGroup.hover();
        await archive.click();
      }
      await page.waitForURL('**/archives/');
      await page.locator('#archive a[href="' + octoberUpdate + '"]').click();
      await page.waitForURL('**' + octoberUpdate);
      check(await page.locator('#article-container').isVisible(), `${width}px opens a public article from the homepage archive route`);

      if (width !== 1440 && width !== 360) continue;
      await page.goBack();
      await page.waitForURL('**/archives/');
      await page.locator('#pagination a[href="/archives/page/2/"]').first().click();
      await page.waitForURL('**/archives/page/2/');
      await checkReturnToList(page, '#archive', mayUpdate, width, { revisit:true });

      await page.goto(base + '/');
      await page.evaluate(() => { window.readingNavigationTest = true; });
      if (compact) await toggle.click();
      else await desktopGroup.hover();
      await menu.locator('.menus_items a[href="/categories/"]').first().click();
      await page.locator('.category-lists a[href="' + siteCategory + '"]').click();
      await page.waitForURL('**' + siteCategory);
      await checkReturnToList(page, '#category', octoberUpdate, width);
      await page.locator('#category a.article-sort-item-title[href="' + octoberUpdate + '"]').click();
      await page.waitForURL('**' + octoberUpdate);
      await page.locator('a.post-meta__tags[href="' + updatesTag + '"]').click();
      await page.waitForURL('**' + updatesTag);
      await checkReturnToList(page, '#tag', octoberUpdate, width);
    }
  } finally { await page.close(); }
}
async function checkMobileArticleToc(context, errors) {
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  try {
    const cases = [
      { width:360, query:'自动化爬虫简报项目记录', article:'/2026/02/18/news/' },
      { width:390, query:'Hello World', article:'/2026/02/10/hello-world/' }
    ];
    for (const {width, query, article} of cases) {
      await page.setViewportSize({ width, height:780 });
      await page.goto(base + '/');
      await page.locator('#search-button > .search').click();
      const search = page.locator('.local-search-input input');
      await search.waitFor();
      await search.fill(query);
      await page.locator('#local-search-results a[href*="' + article + '"]').first().click();
      await page.waitForURL(url => url.pathname === article);
      await page.locator('#article-container .highlight').first().waitFor();
      check(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth),
        `${width}px public article does not overflow the viewport`);

      await page.evaluate(() => scrollTo({ top:500, behavior:'instant' }));
      const toggle = page.locator('#mobile-toc-button');
      const toc = page.locator('#card-toc');
      const firstLink = toc.locator('.toc-link').first();
      await page.waitForFunction(() => document.getElementById('rightside').classList.contains('rightside-show'));
      await toggle.focus();
      await firstLink.evaluate(el => el.focus());
      check(await toggle.evaluate(el => document.activeElement === el &&
        el.getAttribute('aria-controls') === 'card-toc' && el.getAttribute('aria-expanded') === 'false') &&
        !await firstLink.isVisible(), `${width}px closed article contents stay out of the focus order`);

      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.activeElement === document.querySelector('#card-toc .toc-link'));
      check(await firstLink.evaluate(el => document.activeElement === el) &&
        await toggle.getAttribute('aria-expanded') === 'true', `${width}px Enter opens contents and focuses its first link`);
      await page.keyboard.press('Tab');
      check(await toc.evaluate(el => el.contains(document.activeElement)),
        `${width}px Tab reaches another link in the opened contents`);

      await page.keyboard.press('Escape');
      check(await toggle.evaluate(el => document.activeElement === el && el.getAttribute('aria-expanded') === 'false') &&
        !await firstLink.isVisible(), `${width}px Escape closes contents and restores focus`);

      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.activeElement === document.querySelector('#card-toc .toc-link'));
      const id = decodeURIComponent((await firstLink.getAttribute('href')).slice(1));
      await page.keyboard.press('Enter');
      check(await page.evaluate(headingId => document.activeElement === document.getElementById(headingId), id) &&
        await toggle.getAttribute('aria-expanded') === 'false', `${width}px activating a section moves focus into the article`);
      await page.waitForFunction(headingId => {
        const heading = document.getElementById(headingId).getBoundingClientRect();
        return heading.bottom > Math.max(0, document.getElementById('nav').getBoundingClientRect().bottom) &&
          heading.top >= -1 && heading.top < innerHeight / 3;
      }, id);
    }

    await page.setViewportSize({ width:1440, height:800 });
    const desktopLink = page.locator('#card-toc .toc-link').first();
    await desktopLink.waitFor();
    check(await desktopLink.isVisible() && !await page.locator('#mobile-toc-button').isVisible(),
      'desktop contents remain visible as an in-page sidebar');
  } finally { await page.close(); }
}

async function checkDesktopSearchKeyboard(context, errors) {
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  try {
    await page.setViewportSize({ width:1440, height:850 });
    await page.goto(base + '/');
    const trigger = page.getByRole('button', { name:'搜索', exact:true });
    const dialog = page.getByRole('dialog', { name:'搜索' });
    const input = dialog.locator('input');
    const close = dialog.locator('.search-close-button');
    const result = dialog.locator('a[href*="site-update-2026-05-21"]');
    const hasFocus = locator => locator.evaluate(el => el === document.activeElement);
    await page.locator('#blog-info .nav-site-title').focus();
    await page.keyboard.press('Tab');
    check(await hasFocus(page.locator('.nav-travelling')), 'Tab reaches Travelling from the site title');
    await page.keyboard.press('Tab');
    check(await hasFocus(trigger), 'Tab reaches the desktop search button from Travelling');
    await page.keyboard.press('Enter');
    await dialog.waitFor();
    await page.waitForFunction(() => document.activeElement === document.querySelector('.local-search-input input'));
    await input.fill('浅粉主题上线');
    await result.waitFor();
    await page.keyboard.press('Shift+Tab');
    check(await hasFocus(close), 'Shift+Tab moves from the search input to its close button');
    await page.keyboard.press('Shift+Tab');
    check(await hasFocus(result), 'Shift+Tab from close wraps to the Chinese search result');
    await page.keyboard.press('Tab');
    check(await hasFocus(close), 'Tab from the last search result wraps within the dialog');
    await page.keyboard.press('Escape');
    check(await hasFocus(trigger), 'Escape restores focus to the search button');

    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.activeElement === document.querySelector('.local-search-input input'));
    await result.waitFor();
    await page.keyboard.press('Tab');
    check(await hasFocus(result), 'Tab reaches the public article for the existing Chinese query');
    await page.keyboard.press('Enter');
    await page.waitForURL(url => url.pathname === mayUpdate);
    await page.waitForFunction(() => document.activeElement.matches('h1.post-title, #article-container'));
    check(await page.locator('#article-container').isVisible(), 'Enter opens the article and gives it focus');
    await page.goBack();
    await page.waitForURL(base + '/');
    await page.waitForFunction(() => document.activeElement.matches('#search-button > .search'));
    check(await hasFocus(trigger), 'Back returns focus to the homepage search button');
    await page.keyboard.press('Enter');
    await result.waitFor();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Enter');
    check(await hasFocus(trigger), 'the keyboard-operated close button restores trigger focus');
    await dialog.waitFor({ state:'hidden' });
  } finally { await page.close(); }
}

async function checkCompactDrawer(context, errors) {
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  try {
    for (const width of [360, 390]) {
      await page.setViewportSize({ width, height:780 });
      await page.goto(base + '/');
      await page.locator('#nav.show').waitFor();
      const toggle = page.getByRole('button', { name:'导航菜单', exact:true });
      const drawer = page.locator('#sidebar-menus');
      const archive = drawer.locator('a[href="/archives/"]');
      const mask = page.locator('#menu-mask');
      const hasFocus = locator => locator.evaluate(el => document.activeElement === el);

      await page.locator('#search-button > .search').focus();
      await page.keyboard.press('Tab');
      check(await hasFocus(page.locator('#mobile-home[href="/"]')), 'Mobile home follows search');
      await page.keyboard.press('Tab');
      await archive.evaluate(el => el.focus());
      check(await hasFocus(toggle) && await drawer.evaluate(el => el.inert),
        `${width}px Tab reaches the mobile menu button and skips the closed drawer`);
      await page.keyboard.press('Enter');
      check(await hasFocus(archive) && await toggle.getAttribute('aria-expanded') === 'true',
        `${width}px keyboard opening focuses the existing archive link`);
      await page.keyboard.press('Enter');
      await page.waitForURL('**/archives/');
      await page.locator('#archive').waitFor();
      await mask.waitFor({ state:'hidden' });
      await page.goBack();
      await page.waitForURL(base + '/');
      await page.locator('#recent-posts').waitFor();
      check(await drawer.evaluate(el => el.inert && !el.contains(document.activeElement)),
        `${width}px archive and Back leave the drawer closed with no retained hidden focus`);

      await toggle.focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Escape');
      await mask.waitFor({ state:'hidden' });
      check(await hasFocus(toggle) && await toggle.getAttribute('aria-expanded') === 'false',
        `${width}px Escape closes and returns focus to the menu button`);
      await page.mouse.move(50, 450);
      await page.mouse.wheel(0, 250);
      await page.waitForFunction(() => scrollY > 50);
      await page.evaluate(() => scrollTo({top:0, behavior:'instant'}));
      await toggle.click();
      await mask.waitFor();
      await page.setViewportSize({ width:1440, height:780 });
      await mask.waitFor({ state:'hidden' });
      check(await drawer.evaluate(el => el.inert) &&
        await page.evaluate(() => !document.body.style.overflow && !document.body.style.paddingRight),
      `${width}px drawer closes on desktop resize without leaving a scroll lock`);
    }
  } finally { await page.close(); }
}

async function checkMobileThemes(context, errors) {
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  try {
    await page.setViewportSize({ width:390, height:844 });
    for (const [route, selector] of [
      ['/', '.garden-home'], ['/projects/', '.showroom'],
      ['/now/', '.garden-journal'], ['/explore/', '[data-explore-root]']
    ]) {
      await page.goto(base + route);
      await page.locator(selector).waitFor();
      await page.evaluate(() => document.fonts.ready);
      // The homepage banner alone fills the first viewport.
      await page.locator(selector).evaluate(el => el.scrollIntoView({ block:'start', behavior:'instant' }));
      const initial = await page.locator('html').getAttribute('data-theme');
      const palettes = {};
      for (const mode of [initial === 'dark' ? 'light' : 'dark', initial]) {
        await page.locator('#darkmode').evaluate(button => button.click());
        await page.waitForFunction(theme => document.documentElement.dataset.theme === theme, mode);
        await page.screenshot({
          path:'test-results/' + (route.split('/')[1] || 'home') + '-390-' + mode + '.png',
          animations:'disabled'
        });
        const state = await page.locator(selector).evaluate(el => ({
          width: document.documentElement.scrollWidth,
          visible: el.getBoundingClientRect().height > 0,
          background: getComputedStyle(document.body).backgroundColor,
          color: getComputedStyle(el).color
        }));
        check(state.visible && state.width <= 390, `${route} ${mode} fits 390px (actual ${state.width}px)`);
        palettes[mode] = [state.background, state.color].join('/');
      }
      check(palettes.light !== palettes.dark, route + ' switches rendered theme colours');
      check(!await page.locator('script[src*="/js/nuo-community.js"], script[src*="/js/nuo-discuss.js"], script[src*="/js/content-graph.js"]').count(),
        route + ' skips optional clients');
    }
  } finally { await page.close(); }
}

async function checkLazyClients(context, errors) {
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  try {
    await page.goto(base + '/');
    const version = await page.locator('script[src^="/js/nuo-lazy.js"]').evaluate(el => new URL(el.src).search);
    check(/^\?v=[a-f0-9]{10}$/.test(version), 'loader carries the generated asset hash');
    await page.evaluate(() => { window.lazyTest = true; });
    for (const [route, selector] of [
      [octoberUpdate, '[data-nuo-comments] [data-community-follow]'],
      ['/account/', '[data-account-community] a[href="/activity/"]'],
      ['/discuss/', '[data-nuo-discuss]'],
      ['/graph/', '[data-graph-canvas] > svg'],
      [octoberUpdate, '[data-nuo-comments] [data-community-follow]']
    ]) {
      await page.evaluate(url => window.pjax.loadUrl(url), base + route);
      await page.waitForURL(base + route);
      await page.locator(selector).waitFor({ state:'attached' });
      check(await page.evaluate(() => window.lazyTest), route + ' mounts via PJAX without reload');
    }
    for (const name of ['nuo-community','nuo-discuss','content-graph']) {
      const scripts = page.locator('script[src^="/js/' + name + '.js"]');
      check(await scripts.count() === 1 && await scripts.getAttribute('src') === '/js/' + name + '.js' + version,
        name + ' loaded once with the same asset hash');
    }
  } finally { await page.close(); }
}

async function main() {
  const browser = await chromium.launch({ ...(process.env.BROWSER_CHANNEL ? { channel: process.env.BROWSER_CHANNEL } : {}), headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === new URL(base).origin) return route.continue();
      if (url.pathname.endsWith('/pjax.min.js')) return route.fulfill({ contentType:'application/javascript', path:require.resolve('pjax/pjax.min.js') });
      if (url.pathname.includes('/@fortawesome/fontawesome-free@')) return route.fulfill({
        contentType:'text/css',
        body:'.fa-fw{display:inline-block;width:1.25em;text-align:center}.fa-search::before{content:"⌕"}.fa-bars::before{content:"☰"}'
      });
      // The theme's subtitle effect needs the real Typed library; stub only its API.
      if (/typed/i.test(url.pathname)) return route.fulfill({ contentType:'application/javascript', body:'window.Typed=function Typed(el,opts){this.el=el;this.opts=opts||{};};window.Typed.prototype.start=function(){};window.Typed.prototype.stop=function(){};window.Typed.prototype.destroy=function(){};' });
      // All other remote requests are isolated. Specific mocks below override this route.
      if (route.request().resourceType() === 'script') return route.fulfill({ contentType:'application/javascript', body:'' });
      if (route.request().resourceType() === 'stylesheet') return route.fulfill({ contentType:'text/css', body:'' });
      return route.abort();
    });
    let submissions = [], failSubmit = true;
    await context.route('https://comments.1nuo.me/v1/leaderboard/2048', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({
      items: [{ name: '<b>literal</b>', score: 123, achievedAt: 0 }], personalBest: null
    }) }));
    await context.route('https://status.1nuo.me/leaderboard', route => {
      if (route.request().method() === 'POST') {
        submissions.push(route.request().postDataJSON());
        return route.fulfill({ status: failSubmit ? 500 : 200, contentType: 'application/json', body: '{}' });
      }
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify([
        { name: '<b>literal</b>', score: 123, date: '2026-09-06' }
      ]) });
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await checkLazyClients(context, errors);
    await checkMobileThemes(context, errors);
    await checkProjects(context, errors);
    await checkGarden(context);
    await checkArchiveNavigation(context, errors);
    await checkMobileArticleToc(context, errors);
    await checkDesktopSearchKeyboard(context, errors);
    await checkCompactDrawer(context, errors);
    async function go(path) { await page.goto(base + path, { waitUntil: 'domcontentloaded' }); }
    await go('/notes/');
    await page.locator('.nuo-content-tools').waitFor();
    check(await page.evaluate(() => !!window.pjax), 'real PJAX dependency loaded');
    check(await page.locator('.nuo-content-tools [data-action=bookmark]').count() === 1, 'banner notes page has toolbar');
    await page.locator('[data-action=bookmark]').click();
    check(await page.evaluate(() => JSON.parse(localStorage.getItem('nuo:bookmarks:v1'))['/notes'].title) === '笔记', 'bookmark uses actual page title');
    await page.locator('[data-action=share]').click();
    await page.keyboard.press('Tab');
    check(await page.evaluate(() => document.activeElement.dataset.shareAction) === 'download', 'share modal wraps keyboard focus');
    await page.keyboard.press('Shift+Tab');
    check(await page.evaluate(() => document.activeElement.dataset.shareAction) === 'close', 'reverse focus wraps inside modal');
    await page.keyboard.press('Escape');
    check(await page.locator('.nuo-share-modal').count() === 0, 'share modal closes');

    await go('/notes/circuit-analysis/ch1/l1-intro.html');
    await page.locator('.nuo-reading-progress').waitFor({state:'attached'});
    const notePath = await page.evaluate(() => location.pathname.replace(/\/$/, ''));
    await page.evaluate(() => {
      const el = document.getElementById('article-container');
      scrollTo(0, scrollY + el.getBoundingClientRect().top + (el.offsetHeight - innerHeight * .55) * .4 - innerHeight * .25);
    });
    await page.waitForTimeout(350);
    const before = await page.evaluate(path => JSON.parse(localStorage.getItem('nuo:reading:v1'))[path], notePath);
    check(before && before.progress > .3 && before.progress < .5, 'note reading progress is saved');
    await page.locator('.nuo-content-tools a[href="/favorites/"]').click();
    await page.locator('.nuo-library-page').waitFor();
    check(await page.locator('.nuo-reading-progress').count() === 0, 'PJAX departure clears progress indicator');
    check(await page.evaluate(path => JSON.parse(localStorage.getItem('nuo:reading:v1'))[path].title, notePath) === before.title, 'PJAX does not overwrite old note metadata');
    const continuing = page.locator('[data-library-section=continuing] .nuo-library-item-title');
    check((await continuing.first().getAttribute('href')).includes('resume=1'), 'continue link requests restoration');
    await continuing.first().click();
    await page.locator('.nuo-reading-progress').waitFor({state:'attached'});
    await page.waitForTimeout(3300);
    check(await page.evaluate(() => scrollY > 100), 'continue reading restores scroll position');
    await go('/notes/');
    check(await page.locator('.nuo-reading-progress').count() === 0, 'note directory has no reading progress');

    const index = await (await context.request.get(base + '/search.json')).json();
    check(index.some(item => item.url.includes('/notes/') && item.content.includes('戴维南')), 'search includes note body text');
    check(!index.some(item => /^\/(rate|explore)\//.test(item.url)), 'search excludes admin and app resources');

    for (const [width, failure] of [[1280, 'http'], [360, 'offline']]) {
      const searchPage = await context.newPage();
      searchPage.on('pageerror', e => errors.push(e.message));
      await searchPage.setViewportSize({ width, height: 850 });
      let attempts = 0;
      await searchPage.route(base + '/search.json', route => {
        if (++attempts > 1) return route.continue();
        if (failure === 'offline') return route.abort('internetdisconnected');
        return route.fulfill({ status:503, contentType:'text/plain', body:'Unavailable' });
      });
      await searchPage.goto(base + '/');
      const openSearch = searchPage.locator('#search-button > .search');
      await openSearch.click();
      const retry = searchPage.getByRole('button', { name:'重新加载搜索' });
      await retry.waitFor({ timeout:5000 });
      check((await searchPage.locator('#search-load-status').textContent()).includes('请重试'),
        `${width}px search describes the index failure (${failure})`);
      await retry.click();
      const input = searchPage.locator('.local-search-input input');
      await input.waitFor({ timeout:5000 });
      check(attempts === 2 && await input.evaluate(el => el === document.activeElement),
        `${width}px one retry restores search and focuses the input`);
      await input.fill('浅粉主题上线');
      const result = searchPage.locator('#local-search-results a[href*="site-update-2026-05-21"]');
      await result.click();
      await searchPage.waitForURL('**/site-update-2026-05-21/**');
      check(await searchPage.locator('#article-container').isVisible(),
        `${width}px search opens a public article from the homepage`);
      await searchPage.goBack();
      await searchPage.waitForURL(base + '/');
      await searchPage.locator('#search-mask').waitFor({ state:'hidden' });
      await openSearch.click();
      await result.waitFor();
      check(await input.inputValue() === '浅粉主题上线' && attempts === 2,
        `${width}px reopening search after Back keeps the query and results`);
      await searchPage.close();
    }

    await go('/explore/game2048-app/');
    await page.locator('.lb-h').click();
    await page.locator('.lb-name').waitFor();
    check(await page.locator('.lb-name').textContent() === '<b>literal</b>' && await page.locator('.lb-name b').count() === 0, 'leaderboard renders remote HTML as literal text');
    await page.evaluate(() => { g.s = 5000; g.g[0][0] = {v:2048,i:100}; g.c(); });
    await page.locator('#continue-game').click();
    check(!await page.locator('#go').evaluate(el => el.classList.contains('show')), '2048 continues without repeating win dialog');
    await page.evaluate(() => { g.o = true; g.over('结束', '测试'); });
    check(await page.locator('#lb-input').count() === 0, 'account leaderboard does not accept an unrelated nickname');
    check(await page.locator('#lb-form button').textContent() === '登录 / 注册', 'anonymous score submission requires an account');
    await page.evaluate(() => { g.restart(); g.s = 8; g.o = true; g.over('结束', '第二局'); });
    check(await page.locator('#lb-form').count() === 1, 'second game has exactly one account submission form');

    await go('/explore/scl90-app/');
    await page.locator('#startBtn').click();
    const answer = page.locator('.option-btn').nth(1);
    await answer.focus(); await page.keyboard.press('Space');
    check(await answer.getAttribute('aria-pressed') === 'true', 'SCL90 selects by keyboard');
    await page.locator('#nextBtn').click(); await page.locator('#prevBtn').click();
    check(await page.locator('.option-btn').nth(1).getAttribute('aria-pressed') === 'true', 'SCL90 restores answer after navigation');
    for (const app of ['bingo', 'bingo2', 'bingo3', 'bingo4', 'bingo5']) {
      await go(`/explore/${app}-app/`);
      await page.locator('.cell').first().focus(); await page.keyboard.press('Space');
      check(await page.locator('.cell').first().getAttribute('aria-pressed') === 'true' && await page.evaluate(() => document.activeElement.dataset.i === '0'), `${app} keyboard toggle preserves focus`);
      await page.locator('#shareBtn').click();
      check(await page.evaluate(() => document.activeElement.id === 'closeModalBtn'), `${app} dialog receives initial focus`);
      await page.keyboard.press('Shift+Tab');
      check(await page.evaluate(() => document.activeElement.id === 'downloadBtn'), `${app} dialog reverse Tab wraps`);
      await page.keyboard.press('Tab');
      check(await page.evaluate(() => document.activeElement.id === 'closeModalBtn'), `${app} dialog forward Tab wraps`);
      await page.keyboard.press('Escape');
      check(await page.evaluate(() => document.activeElement.id === 'shareBtn') && !await page.locator('#shareModal').evaluate(el => el.classList.contains('active')), `${app} Escape closes and restores focus`);
    }
    await go('/explore/draw-app/');
    await page.locator('#jar').focus(); await page.keyboard.press('Enter');
    await page.evaluate(() => { draw(); draw(); });
    await page.waitForFunction(() => !drawing);
    check(await page.evaluate(() => usedIndices.length === 1), 'fortune keyboard and repeated calls consume one draw');

    await go('/explore/tarot-app/');
    await page.getByRole('button', { name: '三张', exact: true }).click();
    await page.locator('#drawBtn').click();
    await page.locator('.position-card').first().waitFor();
    check(await page.locator('.position-card').count() === 3, 'tarot three-card spread renders');
    check(await page.evaluate(() => {
      const labels = [...document.querySelectorAll('.position-name')].map(el => el.textContent.includes('(逆)'));
      const meanings = [...document.querySelectorAll('#multiResult .result > div')].map(el => el.textContent.includes('（逆位）'));
      return labels.every((value, i) => value === meanings[i]);
    }), 'tarot orientation matches each explanation');

    let failData = true;
    await page.route('**/rate/rate_data.json', route => failData ? route.fulfill({ status: 500, body: '{}' }) : route.continue());
    await go('/rate/');
    await page.locator('#rate-load-retry').waitFor({ state: 'visible' });
    failData = false;
    await page.locator('#rate-load-retry').click();
    await page.locator('.nuo-card').first().waitFor();
    check(await page.locator('.nuo-card').count() === attractionCount, 'rate data retries after HTTP failure');
    await page.locator('#filter-search').fill('NO_MATCH_123');
    check(await page.locator('#global-avg-score').innerText() === '—', 'empty filter clears average');
    check(await page.locator('#cards-container').innerText() === '没有符合条件的景点。', 'empty filter has explicit message');
    await page.locator('#filter-search').fill('');
    await page.locator('#btn-map').click();
    await page.waitForTimeout(600);
    // Key-free preview must recover after config is supplied. No actual map writes.
    if (base.includes('127.0.0.1')) {
      await page.locator('#travel-map-retry').waitFor({ state: 'visible' });
      check(await page.locator('#travel-map-list li').count() === attractionCount, 'map failure preserves place list');
      let failSdk = true;
      await page.route('https://map.qq.com/api/gljs*', route => failSdk ? route.abort() : route.fulfill({
        contentType: 'application/javascript', body: `window.TMap={
          LatLng:class{constructor(lat,lng){this.lat=lat;this.lng=lng}},
          Map:class{constructor(){window.testMapCount=(window.testMapCount||0)+1}fitBounds(){}setCenter(){}setZoom(){}resize(){}destroy(){}getCenter(){return {}}},
          MultiMarker:class{constructor(o){window.testMarkerCount=o.geometries.length}on(){}},
          MarkerStyle:class{},LatLngBounds:class{extend(){}},
          InfoWindow:class{close(){}open(){}setPosition(){}setContent(){}}
        };`
      }));
      await page.evaluate(() => { window.__NUO_TENCENT_LBS__ = {key:'isolated-test'}; });
      await page.locator('#travel-map-retry').click();
      await page.getByText(/地图暂时无法加载：地图 SDK 加载失败/).waitFor();
      failSdk = false;
      await page.locator('#travel-map-retry').click();
      await page.getByText(mapSuccessText).waitFor();
      check(await page.evaluate(expected => testMarkerCount === expected && testMapCount === 1, mappedCount), 'map SDK retries successfully after network failure');
    } else {
      await page.getByText(mapSuccessText).waitFor({timeout:25000});
      check(true, 'deployed map initializes with real SDK and all places');
    }

    await page.locator('.nuo-content-tools a[href="/favorites/"]').click();
    await page.locator('.nuo-library-page').waitFor();
    await page.locator('.nuo-library-item-title').filter({hasText:'1nuo 评测'}).first().click();
    await page.locator('.nuo-card').first().waitFor();
    check(await page.locator('.nuo-card').count() === attractionCount, 'rate page can be revisited after PJAX departure');

    await go('/rate/admin/');
    await page.locator('#in-id').waitFor();
    const id = await page.locator('#in-id').inputValue();
    await page.evaluate(() => { generateJSON(true); generateJSON(true); });
    check(await page.locator('#in-id').inputValue() === id && !!id, 'admin record id stays stable across previews');
    await page.locator('#in-name').fill('打卡记录');
    check(await page.evaluate(() => { validateRecord(); return true; }), 'quick check-in saves without coordinates or scores');
    await page.locator('#in-overall').selectOption('4');
    await page.locator('#in-quick-note').fill('一句话感受');
    const quick = await page.evaluate(() => JSON.parse(generateJSON(true)));
    check(quick.quick_checkin.overall === 4 && quick.quick_checkin.note === '一句话感受', 'quick check-in keeps optional overall score and note');
    check(!('final_score' in quick) && Object.keys(quick.scores).length === 0, 'quick check-in defers detailed scores');
    check(!('coordinates' in quick), 'quick check-in omits coordinates it does not have');
    await page.locator('.score-item .in-base').first().fill('8');
    await page.locator('#in-name').fill('验证记录');
    await page.locator('#in-lat').fill('34.8');
    check(await page.evaluate(() => { try {validateRecord(); return false;} catch {return true;} }), 'admin rejects partial coordinates before saving');
    await page.locator('#in-lng').fill('110');
    check(await page.evaluate(() => { validateRecord(); return true; }), 'admin accepts a complete coordinate pair');
    await page.locator('#in-lat').fill('91');
    check(await page.evaluate(() => { try {validateRecord(); return false;} catch {return true;} }), 'admin rejects out-of-range coordinates before saving');
    await page.locator('#in-lat').fill('0'); await page.locator('#in-lng').fill('0');
    check(await page.evaluate(() => { validateRecord(); return true; }), 'admin accepts valid zero coordinates');

    await go('/graph/');
    await page.locator('[data-graph-canvas] > svg').waitFor();
    const nodeCount = await page.locator('.nuo-graph-node').count();
    check(nodeCount > 10, 'content graph renders content nodes');
    check(await page.locator('.nuo-graph-edges path').count() > 0, 'content graph renders topic links');
    check(await page.locator('[data-graph-stats] .nuo-graph-stat').count() === 3, 'content graph shows data overview');
    check(await page.locator('[data-graph-skeleton]').isHidden(), 'loading skeleton is replaced by the graph');
    fs.mkdirSync('test-results', {recursive:true});
    await page.screenshot({path:'test-results/content-graph.png'});
    await page.locator('[data-graph-canvas]').screenshot({path:'test-results/content-graph-canvas.png'});
    await page.locator('.nuo-graph-kind').first().click();
    check(await page.locator('.nuo-graph-node').count() < nodeCount, 'content graph filters by content type');
    check((await page.locator('[data-graph-status]').textContent()).includes('节点'), 'content graph reports the filtered scope');
    await page.locator('.nuo-graph-kind').first().click();
    await page.locator('[data-graph-action=in]').click();
    await page.locator('[data-graph-action=reset]').click();
    check(await page.locator('.nuo-graph-node').count() === nodeCount, 'view controls do not drop nodes');
    check(await page.locator('.nuo-graph-controls .nuo-graph-icon').count() === 4, 'view controls use vector icons');
    await page.locator('[data-graph-action=labels]').click();
    check(await page.locator('.nuo-graph-node.is-labeled').count() === nodeCount, 'label toggle reveals every node label');
    await page.locator('[data-graph-action=labels]').click();
    await page.locator('.nuo-graph-node').first().locator('circle.nuo-graph-dot').hover();
    check(await page.locator('[data-graph-card]').isVisible(), 'hovering a node shows its detail card');
    check(await page.locator('.nuo-graph-node.is-dim').count() > 0, 'hovering dims unrelated nodes');
    // Both themes are checked on their own; dark mode is not inferred from light.
    const lightSurface = await page.evaluate(() => getComputedStyle(document.querySelector('.nuo-graph-page')).getPropertyValue('--graph-surface').trim());
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.waitForTimeout(200);
    const darkSurface = await page.evaluate(() => getComputedStyle(document.querySelector('.nuo-graph-page')).getPropertyValue('--graph-surface').trim());
    check(lightSurface !== darkSurface && darkSurface.length > 0, 'graph tokens switch with the colour theme');
    await page.locator('[data-graph-canvas]').screenshot({path:'test-results/content-graph-dark.png'});
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    await page.waitForTimeout(150);
    await page.locator('.nuo-graph-node').first().focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(url => !url.pathname.startsWith('/graph/'));
    check(!new URL(page.url()).pathname.startsWith('/graph/'), 'content graph node opens a page by keyboard');
    await go('/graph/');
    await page.locator('.nuo-graph-topic').nth(1).click();
    const filtered = await page.locator('.nuo-graph-node').count();
    check(filtered > 0 && filtered < nodeCount, 'content graph filters by topic');
    check((await page.locator('[data-graph-status]').textContent()).includes('主题'), 'content graph reports the active topic');

    // Site navigation is PJAX-based, so the graph must render after an in-page switch too.
    await go('/');
    const graphMenuItem = page.locator('#nav a.site-page[href="/graph/"]').first();
    if (!(await graphMenuItem.isVisible())) {
      // The entry lives in a dropdown; open whichever group holds it.
      await page.locator('#nav .menus_item', { has: page.locator('a[href="/graph/"]') })
        .locator('.site-page.group').first().hover();
    }
    await graphMenuItem.click();
    await page.locator('[data-graph-canvas] > svg').waitFor();
    check(await page.locator('.nuo-graph-node').count() > 10, 'content graph renders after a PJAX navigation');
    check(await page.evaluate(() => !!window.pjax), 'PJAX stayed active across the graph navigation');

    await go('/notes/circuit-analysis/ch1/l5-kcl.html');
    await page.locator('.nuo-related-item').first().waitFor();
    check((await page.locator('.nuo-related-heading').textContent()).includes('电路分析'), 'note page shows its course tag');
    const neighbourTitles = await page.locator('.nuo-related-item .nuo-related-title').allTextContents();
    check(neighbourTitles.includes('L4 无源元件') && neighbourTitles.includes('L6 KVL'), 'note page links the lessons before and after it');

    await go('/2026/02/18/news/');
    await page.locator('.nuo-related-item').first().waitFor();
    check((await page.locator('.nuo-related-heading').textContent()).includes('相关笔记'), 'an electrical post links to course notes');
    await go('/2026/06/10/tao-yuanming-what-kind-of-life/');
    check(await page.locator('.nuo-related').count() === 0, 'an unrelated post shows no related-notes block');

    await go('/2026/09/30/site-update-2026-09-30/');
    await page.locator('.nuo-content-tools [data-action=reading-mode]').click();
    check(await page.evaluate(() => document.body.classList.contains('nuo-reading-mode')), 'reading mode hides the sidebar chrome');
    check(await page.evaluate(() => document.getElementById('sidebar').offsetParent === null), 'reading mode actually hides the sidebar element');
    await page.locator('[data-action=font-larger]').click();
    const scaled = await page.evaluate(() => parseFloat(getComputedStyle(document.getElementById('article-container')).fontSize));
    check(scaled > 17, 'reading mode increases the article font size');
    await page.screenshot({path:'test-results/reading-mode.png'});
    await page.keyboard.press('Escape');
    check(!await page.evaluate(() => document.body.classList.contains('nuo-reading-mode')), 'Escape leaves reading mode');
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('.nuo-content-tools [data-action=reading-mode]').click();
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('.nuo-content-tools [data-action=reading-mode]').waitFor();
    check(await page.evaluate(() => document.body.classList.contains('nuo-reading-mode')), 'reading mode preference survives a reload');
    await page.keyboard.press('Escape');
    await go('/rate/');
    check(!await page.evaluate(() => document.body.classList.contains('nuo-reading-mode')), 'reading mode does not apply to non-article pages');

    await page.setViewportSize({width:390,height:844});
    await go('/graph/');
    await page.locator('[data-graph-canvas] > svg').waitFor();
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), 'content graph has no horizontal overflow on mobile');
    const touch = await page.locator('.nuo-graph-btn').first().boundingBox();
    check(touch && touch.height >= 44, 'graph controls meet the 44px touch target on mobile');
    await go('/notes/');
    await page.locator('.nuo-content-tools').waitFor();
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), 'mobile notes page has no horizontal overflow');
    fs.mkdirSync('test-results', {recursive:true});
    await page.waitForTimeout(1200);
    await page.screenshot({path:'test-results/mobile-notes.png'});
    console.log('PAGE_ERRORS', JSON.stringify(errors));
    check(errors.length === 0, 'no uncaught browser errors');
    console.log(`PASS: ${checks} browser checks against ${base}`);
  } catch (error) {
    fs.mkdirSync('test-results', {recursive:true});
    fs.writeFileSync('test-results/failure.txt', String(error.stack || error));
    for (const [i, page] of browser.contexts().flatMap(context => context.pages()).entries()) {
      await page.screenshot({ path:path.join('test-results', `failure-${i}.png`), fullPage:true }).catch(() => {});
    }
    throw error;
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
