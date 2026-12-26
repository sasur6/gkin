# GKIN website

The GKIN website as plain HTML, CSS and JavaScript, in Dutch and Indonesian. No PHP, database or admin area.

- `content/`: the text of every page
- `static/`: photos, documents (PDF), styles, scripts and `.htaccess`
- `site.json`: menus, footer, homepage text and the regions
- `build.mjs`: combines these into the finished website
- `missing-files.txt`: photos and documents that were already gone from gkin.org. Pages leave them out; put a file back under the listed name in `static/` and it returns
- `public/`: the finished website (made by the build, not stored in git)

## Build

Needs only [Node.js](https://nodejs.org) 22 or newer.

```
node build.mjs
```

The build stops with a list if a link, photo or document is missing.

## Publish on Apache

Copy everything **inside** `public/` to the web folder (`htdocs`, `/var/www/html` or `httpdocs`), including the hidden file `.htaccess`.

All links are relative, so a subfolder works too. In that case set `basePath` in `site.json` to that folder, for example `"/gkin/"`, and build again. Only the "page not found" page needs this.

If `.htaccess` has no effect, set `AllowOverride All` for the web folder in the Apache configuration.

## Change something

**Preaching roster**: edit the tables in `content/nl/preekrooster.html` and `content/id/jadwal-kebaktian.html`. The homepage reads its next three service dates from these pages and skips dates that have passed.

**News or online service**: add a file to `content/nl/nieuws/`, `content/nl/diensten/`, `content/id/warta-gereja/` or `content/id/kebaktian-online/`:

```
---
title: Title of the service - ds. Name
date: 2027-01-03
photo: /images/artikel/2027/photo.jpg
translation: /id/kebaktian-online/title.html
---
<p>Text</p>
```

`photo` and `translation` are optional. Lists, the homepage and the footer update when you build. Links to other pages start with `/`; the build makes them relative.

**E-mail addresses** are stored encoded, against spam: `data-u` is the part before the @ and `data-d` the part after it, both in base64.

## The 3D castle

The homepage opens with a castle in which every page from the menu is a wall. Scroll or use the arrow keys (up is forward) to walk, and click a wall to open the page. The regular homepage follows after the last door.

- `static/js/castle.js`: the castle, the route and the controls
- `castle()` in `build.mjs`: what is written on the walls; it follows the menu in `site.json`
- `static/js/three.min.js`: the parts of [Three.js](https://threejs.org) 0.188 (MIT licence) that the castle uses. If you use another part, bundle it again with esbuild

Browsers without 3D support or JavaScript show only the regular homepage. To remove the castle, take `${castle(lang)}` out of `home()` in `build.mjs`.

## Still loaded from other sites

YouTube videos, Google Maps and the Google Calendar on the activities page.
