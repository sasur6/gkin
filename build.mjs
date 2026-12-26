// Builds the website: content/ + static/ -> public/
//   node build.mjs
// Needs only Node.js. Upload the contents of public/ to the web server.
import fs from 'node:fs';
import path from 'node:path';
import './static/js/roster.js';

const root = import.meta.dirname;
const out = path.join(root, 'public');
const site = JSON.parse(fs.readFileSync(path.join(root, 'site.json'), 'utf8'));
const esc = (s = '') => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const problems = [];

// Photos and documents that gkin.org itself no longer had when its pages were copied.
// Pages leave them out. Put a file back in static/ and it shows up again.
const missing = new Set(fs.readFileSync(path.join(root, 'missing-files.txt'), 'utf8').split(/\r?\n/).filter((f) => f && !fs.existsSync(path.join(root, 'static', f))));
const withoutMissing = (html) => html
  .replace(/<(img|iframe)\b[^>]*?src="([^"]*)"[^>]*>(?:<\/iframe>\n?(?:<p><a [^>]*>(?:PDF openen|Buka PDF)<\/a><\/p>)?)?/g, (tag, _, src) => missing.has(src) ? '' : tag)
  .replace(/<a\b[^>]*?href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, (tag, href, text) => missing.has(href) ? text : tag)
  .replace(/<p>(?:\s|<\/?(?:em|strong|br)>)*<\/p>\n?/g, '');

// ---- Read the pages
const pages = new Map();

for (const entry of fs.readdirSync(path.join(root, 'content'), { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith('.html')) continue;
  const file = path.join(entry.parentPath, entry.name);
  const url = '/' + path.relative(path.join(root, 'content'), file).replaceAll('\\', '/');
  const [, head, body] = fs.readFileSync(file, 'utf8').replace(/\r/g, '').match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) || [];
  if (!head) { problems.push(`${url}: the page must start with --- title: ... ---`); continue; }
  const page = { url, body: withoutMissing(body), lang: url.startsWith('/id/') ? 'id' : 'nl' };
  for (const line of head.split('\n')) page[line.slice(0, line.indexOf(':')).trim()] = line.slice(line.indexOf(':') + 1).trim();
  if (missing.has(page.photo)) delete page.photo;
  page.section = Object.keys(site[page.lang].sections).find((s) => url.startsWith(`/${page.lang}/${s}/`));
  // "Title - ds. Name": the name gets its own line
  const split = site[page.lang].sections[page.section]?.type === 'services' && page.title.match(/^(.+?)(?:\s+[-–]|(?<=[?!…]))\s+((?:ds|pdt|dr|drs|br|zr|mw|bpk|ibu|sdr|sdri|prof|pastor|ev|dhr)\b.*)$/i);
  [page.heading, page.speaker] = split ? [split[1], split[2]] : [page.title, ''];
  pages.set(url, page);
}

const inSection = (lang, section) => [...pages.values()].filter((p) => p.lang === lang && p.section === section)
  .sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.url.localeCompare(a.url, undefined, { numeric: true }));

// ---- Helpers
const plain = (html, max = 200) => {
  const text = html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/\s+/g, ' ').replace(/ ([.,;:!?])/g, '$1').trim();
  return text.length <= max ? text : text.slice(0, max).replace(/\s+\S*$/, '') + ' …';
};
const day = (date, lang) => date ? new Date(date + 'T12:00:00Z').toLocaleDateString(lang === 'nl' ? 'nl-NL' : 'id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
const photo = (src) => src ? `<img src="${esc(src)}" alt="" loading="lazy">` : '<span class="no-photo"></span>';

// Turns /nl/page.html into a relative link, so the site works in any folder.
const relative = (html, from) => html.replace(/\b(href|src|data-roster)="(\/[^"]*)"/g, (_, attr, target) => {
  const [file, hash = ''] = target.split(/(?=#)/);
  if (!fs.existsSync(path.join(root, 'static', decodeURI(file))) && !written.has(file)) problems.push(`${from}: missing ${file}`);
  return `${attr}="${path.posix.relative(path.posix.dirname(from), file) || path.posix.basename(file)}${hash}"`;
});

const rosters = {};
for (const lang of ['nl', 'id']) rosters[lang] = GkinRoster.parse(pages.get(site[lang].roster).body);
const venuesIn = (lang, region) => Object.values(rosters[lang].venues).filter((v) => v.town && region.includes(v.town));

function regions(lang) {
  const items = site[lang].regions.map((url) => pages.get(url)).filter(Boolean);
  return `<div class="region-grid">${items.map((p) => {
    const venues = venuesIn(lang, p.title);
    return `<article>${photo(p.photo)}<h3><a href="${p.url}">${esc(p.title.replace(/^GKIN\s+/, ''))}</a></h3><ul>${venues.map((v) => `<li><b>${v.time}</b> <span>${esc(v.name + (venues.length > 1 ? ', ' + v.town : ''))}</span></li>`).join('')}</ul></article>`;
  }).join('')}</div>`;
}

// ---- Page layouts
function shell({ url, lang, title, content, translation, home }) {
  const t = site[lang];
  const other = lang === 'nl' ? 'id' : 'nl';
  const current = (link) => link === url || (link.endsWith('/index.html') && link.split('/').length > 3 && url.startsWith(link.slice(0, -10)));
  const menu = t.menu.map(([label, link]) => `<li><a href="${link}"${current(link) ? ' aria-current="page"' : ''}>${esc(label)}</a></li>`).join('');
  const languages = ['nl', 'id'].map((l) => `<li><a href="${l === lang ? url : translation || site[other].home}"${l === lang ? ' aria-current="true"' : ''} hreflang="${l}" title="${site[l].name}">${l.toUpperCase()}</a></li>`).join('');
  const recent = inSection(lang, t.services).slice(0, 3).map((p) => `<li><a href="${p.url}">${esc(p.title)}</a></li>`).join('');
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(home ? 'GKIN – Gereja Kristen Indonesia Nederland' : title + ' – GKIN')}</title>
<meta name="description" content="${esc(home ? t.description : title)}">
<link rel="icon" href="/images/logo.png">
<link rel="stylesheet" href="/css/site.css">
<script src="/js/site.js" defer></script>${home ? '\n<script src="/js/roster.js" defer></script>' : ''}
</head>
<body class="${home ? 'is-home' : 'is-inner'}">
<a class="skip" href="#content">${esc(t.skip)}</a>
<header class="top"><div class="wrap top-row">
<a class="brand" href="${t.home}"><img src="/images/logo.png" alt="" width="60" height="56"><span><strong>GKIN</strong> <small>Gereja Kristen Indonesia Nederland</small></span></a>
<button class="menu-button" type="button" aria-expanded="false" aria-controls="main-menu">Menu</button>
<nav id="main-menu" class="main-menu" aria-label="Menu" data-more="${esc(t.more)}"><ul>${menu}</ul></nav>
<div class="lang"><ul class="languages">${languages}</ul></div>
</div></header>
${content}
<footer class="bottom"><div class="wrap"><div class="footer-cols">
<div class="footer-brand"><img src="/images/logo.png" alt="" width="100" height="93" loading="lazy"><p><strong>GKIN</strong><br>Gereja Kristen Indonesia Nederland</p></div>
<div><h3>${esc(t.recent)}</h3><ul>${recent}</ul></div>
<div><h3>${esc(t.links)}</h3><ul>${t.footer.map(([label, link]) => `<li><a href="${link}">${esc(label)}</a></li>`).join('')}</ul></div>
</div><p class="copyright">© ${new Date().getFullYear()} GKIN</p></div></footer>
</body>
</html>
`;
}

function home(lang) {
  const t = site[lang];
  const [lead, ...rest] = inSection(lang, t.services);
  const video = lead.body.match(/https:\/\/(?:www\.)?(?:youtube(?:-nocookie)?\.com|youtu\.be)\/[^\s"<]+/)?.[0].replace(/www\.youtube-nocookie\.com\/embed\/([\w-]+).*/, 'www.youtube.com/watch?v=$1');
  const texts = { ...t.rosterTexts };
  const by = (p) => p.speaker ? `<p class="by">${esc(p.speaker)}</p>` : '';
  const content = `<section class="hero"><div class="hero-text"><h1>${esc(t.welcome)}</h1><p>${esc(t.intro)}</p><div class="actions"><a class="cta" href="${t.roster}">${esc(t.toRoster)}</a><a class="cta ghost" href="${t.about}">${esc(t.toAbout)}</a></div></div>
<img class="hero-photo" src="/images/hero.webp" alt="${esc(t.heroAlt)}" width="1600" height="1067" fetchpriority="high"></section>
<section class="services" aria-labelledby="services-title" data-roster="${t.roster}" data-texts="${esc(JSON.stringify(texts))}"><div class="wrap">${GkinRoster.render(GkinRoster.upcoming(rosters[lang], 3), texts)}</div></section>
<main id="content" class="home-content" tabindex="-1">
<section class="ole" id="online" aria-labelledby="ole-title"><div class="wrap"><h2 id="ole-title">${esc(t.online)}</h2><div class="ole-grid">
<article class="lead">${photo(lead.photo || t.servicePhoto)}<div><h3><a href="${lead.url}">${esc(lead.heading)}</a></h3>${by(lead)}<p>${esc(plain(lead.body.replace(/<iframe[\s\S]*?<\/iframe>/g, '')))}</p><div class="actions">${video ? `<a class="cta solid" href="${esc(video)}" target="_blank" rel="noopener">${esc(t.watch)}</a>` : ''}<a class="more" href="${lead.url}">${esc(t.details)}</a></div></div></article>
<div class="earlier"><h3>${esc(t.earlier)}</h3>${rest.slice(0, 2).map((p) => `<article>${photo(p.photo || t.servicePhoto)}<h4><a href="${p.url}">${esc(p.heading)}</a></h4>${by(p)}</article>`).join('')}<p><a class="more" href="/${lang}/${t.services}/index.html">${esc(t.allServices)}</a></p></div>
</div></div></section>
<section class="regions" aria-labelledby="regions-title"><div class="wrap"><h2 id="regions-title">${esc(t.ourRegions)}</h2>${regions(lang)}</div></section>
<section class="practical" aria-labelledby="practical-title"><div class="wrap"><h2 id="practical-title">${esc(t.practical)}</h2><ul>${t.practicalLinks.map(([label, link, text]) => `<li><a href="${link}"><strong>${esc(label)}</strong> <span>${esc(text)}</span></a></li>`).join('')}</ul></div></section>
</main>`;
  return shell({ url: t.home, lang, content, home: true, translation: site[lang === 'nl' ? 'id' : 'nl'].home });
}

function article(p) {
  const t = site[p.lang];
  const section = site[p.lang].sections[p.section];
  const list = section && section.type !== 'regions' ? inSection(p.lang, p.section) : [];
  const i = list.indexOf(p);
  const nav = [list[i + 1] && `<a href="${list[i + 1].url}">← ${esc(list[i + 1].title)}</a>`, i > 0 && `<a href="${list[i - 1].url}">${esc(list[i - 1].title)} →</a>`].filter(Boolean);
  const wide = /<table/.test(p.body);
  const body = p.body.replace(/<table[\s\S]*?<\/table>/g, '<div class="scroll">$&</div>');
  const picture = p.photo && section?.type !== 'services' && !p.body.includes(p.photo) ? `<img class="photo" src="${esc(p.photo)}" alt="">` : '';
  const content = `<main id="content" class="wrap page" tabindex="-1"><h1>${esc(p.heading)}</h1>${p.speaker ? `<p class="by">${esc(p.speaker)}</p>` : ''}${section && section.type !== 'regions' && p.date ? `<p class="date"><time datetime="${p.date}">${day(p.date, p.lang)}</time></p>` : ''}
<div class="article${wide ? ' wide' : ''}">${picture}
${body.trim()}
</div>${nav.length ? `<nav class="article-nav" aria-label="${esc(t.articleNav)}">${nav.join('')}</nav>` : ''}</main>`;
  return shell({ url: p.url, lang: p.lang, title: p.title, translation: p.translation, content });
}

function listing(lang, name) {
  const t = site[lang];
  const section = t.sections[name];
  const url = `/${lang}/${name}/index.html`;
  let body;
  if (section.type === 'regions') {
    body = `<div class="regions-page"><div class="regions">${regions(lang)}</div></div>`;
  } else {
    const years = Map.groupBy(inSection(lang, name), (p) => (p.date || '').slice(0, 4));
    body = `<label class="filter">${esc(t.filter)}<input type="search" id="filter" autocomplete="off"></label><div class="list">${[...years].map(([year, items]) => `<section><h2>${year}</h2><ul>${items.map((p) => `<li><a href="${p.url}"><time datetime="${p.date}">${day(p.date, lang)}</time><strong>${esc(p.heading)}</strong>${p.speaker ? `<span>${esc(p.speaker)}</span>` : ''}</a></li>`).join('')}</ul></section>`).join('')}</div>`;
  }
  return shell({ url, lang, title: section.title, translation: section.translation, content: `<main id="content" class="wrap page" tabindex="-1"><h1>${esc(section.title)}</h1>${body}</main>` });
}

// ---- Write everything
const files = new Map();
for (const lang of ['nl', 'id']) {
  files.set(site[lang].home, () => home(lang));
  for (const name of Object.keys(site[lang].sections)) files.set(`/${lang}/${name}/index.html`, () => listing(lang, name));
}
for (const p of pages.values()) {
  if (files.has(p.url)) problems.push(`${p.url}: this address is made automatically`);
  else files.set(p.url, () => article(p));
}
const written = new Set(files.keys());

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(root, 'static'), out, { recursive: true });
for (const [url, make] of files) {
  fs.mkdirSync(path.dirname(path.join(out, url)), { recursive: true });
  fs.writeFileSync(path.join(out, url), relative(make(), url));
}
// The error page can appear at any address, so its links start at the site root.
const rooted = (html) => html.replace(/\b(href|src)="\//g, `$1="${site.basePath}`);
const htaccess = path.join(out, '.htaccess');
fs.writeFileSync(htaccess, fs.readFileSync(htaccess, 'utf8').replace('ErrorDocument 404 /', `ErrorDocument 404 ${site.basePath}`));
fs.writeFileSync(path.join(out, '404.html'), rooted(shell({ url: '/index.html', lang: 'nl', title: site.nl.notFound, translation: '/id/index.html', content: `<main id="content" class="wrap page" tabindex="-1"><h1>${site.nl.notFound}</h1><p lang="id">${site.id.notFound}</p><p><a class="cta solid" href="/index.html">${site.nl.toHome}</a></p></main>` })));

console.log(`${files.size} pages written to public/`);
if (problems.length) {
  const unique = [...new Set(problems)];
  console.log(`${unique.length} problems:\n  ` + unique.slice(0, 40).join('\n  '));
  process.exitCode = 1;
}
