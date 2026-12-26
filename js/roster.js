/*
 * Reads the preaching roster tables and shows the next services on the homepage.
 * Used in the browser and by build.mjs, so the homepage follows the roster page.
 *
 * Table 1: region code | address | starting time
 * Then one table per date: a row with the date, then region code | preacher | language | remarks
 */
(function (root) {
  var MONTHS = { jan: 1, feb: 2, maa: 3, mrt: 3, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, aug: 8, agu: 8, sep: 9, okt: 10, oct: 10, nov: 11, dec: 12, des: 12 };
  var ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', eacute: 'é', euml: 'ë', iuml: 'ï', ouml: 'ö', uuml: 'ü', egrave: 'è', ndash: '–', rsquo: '’' };
  var pad = function (n) { return String(n).padStart(2, '0'); };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };

  function text(html) {
    return html.replace(/<!--[\s\S]*?-->/g, '').replace(/<\/?(p|div|br|li)\b[^>]*>/gi, ' ').replace(/<[^>]+>/g, '')
      .replace(/&#(x?)([0-9a-f]+);/gi, function (_, x, n) { return String.fromCodePoint(parseInt(n, x ? 16 : 10)); })
      .replace(/&(\w+);/g, function (m, n) { return ENTITIES[n] || m; })
      .replace(/[\s\u00a0\u200b]+/g, ' ').trim();
  }

  function parse(html) {
    var venues = {}, dates = [];
    (html.match(/<table[\s\S]*?<\/table>/gi) || []).forEach(function (table) {
      var current = null;
      (table.match(/<tr[\s\S]*?<\/tr>/gi) || []).forEach(function (tr) {
        var cells = (tr.match(/<t[dh]\b[\s\S]*?<\/t[dh]>/gi) || []).map(text);
        var filled = cells.filter(Boolean);
        var date = filled.length === 1 && filled[0].match(/^(.*?\b(\d{1,2})\s+([a-z]{3})[a-z]*\.?\s+(\d{4}))\s*(.*)$/i);
        if (date && MONTHS[date[3].toLowerCase()]) {
          current = { date: date[4] + '-' + pad(MONTHS[date[3].toLowerCase()]) + '-' + pad(date[2]), label: date[1], name: date[5].replace(/^[\s–()-]+|[\s–()-]+$/g, ''), services: [] };
          dates.push(current);
        } else if (current) {
          var service = row(cells, venues);
          if (service) current.services.push(service);
        } else if (cells.length === 3) {
          var time = cells[2].match(/\b(\d{1,2})[:.](\d{2})\b/);
          if (time) venues[cells[0]] = venue(cells[1], pad(time[1]) + ':' + time[2]);
        }
      });
    });
    dates.forEach(function (d) {
      d.services.sort(function (a, b) { return (a.time || '99') < (b.time || '99') ? -1 : (a.time || '99') > (b.time || '99') ? 1 : 0; });
    });
    return { venues: venues, dates: dates };
  }

  function venue(address, time) {
    var parts = address.split(/\s+-\s+|\s+-$/).filter(Boolean);
    return { name: parts[0] || '', town: (parts[parts.length - 1] || '').replace(/^\d{4}\s?([A-Z]{2}\b)?/, '').trim(), address: address, time: time };
  }

  function row(cells, venues) {
    var codes = (cells[0] || '').split('/').map(function (c) { return c.trim(); }).filter(function (c) { return venues[c]; });
    if (cells.length < 3 || !codes.length) return null;
    var place = venues[codes[0]], notes = cells[3] || '';
    var preacher = cells[1].replace(/^[\s–-]+|[\s–-]+$/g, '');
    var time = preacher ? place.time : '';
    notes = notes.replace(/(?:aanvang|dimulai pukul|start)\s*:?\s*(\d{1,2})[:.](\d{2})(?:\s*(?:uur|u)\b)?/i, function (_, h, m) { time = pad(h) + ':' + m; return ''; });
    var online = /\bOLE\b/.test(notes);
    notes = notes.replace(/\bOLE\b/g, '').replace(/\s+/g, ' ').replace(/^[\s,;-]+|[\s,;-]+$/g, '');
    // "... in Opstandingskerk": the service is elsewhere, so do not link to the usual church.
    var elsewhere = /\b(?:in|di)\s+(?:de\s+)?[a-z]+kerk\b/i.test(notes);
    return {
      towns: codes.map(function (c) { return venues[c].town; }).join(' / '), venue: elsewhere ? '' : place.name, address: place.address,
      time: time, preacher: preacher, languages: /^[A-Z](\s*\+\s*[A-Z])*$/.test(cells[2]) ? cells[2].split(/\s*\+\s*/) : [], online: online, notes: notes
    };
  }

  function today() {
    // The date in the Netherlands, wherever the visitor is.
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  }

  function upcoming(roster, count) {
    var now = today();
    return roster.dates.filter(function (d) { return d.date >= now && d.services.length; })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; }).slice(0, count);
  }

  function render(dates, t) {
    var buttons = dates.map(function (d, i) {
      return '<button type="button" aria-controls="day-' + i + '" aria-pressed="' + !i + '">' + esc(d.label) + '</button>';
    }).join('');
    var days = dates.map(function (d, i) {
      var items = d.services.map(function (s) {
        var name = esc(s.venue).replace(/([a-z]{6})(doopgezind|kerk)/gi, '$1&shy;$2');
        var place = s.time && s.venue ? '<a href="https://www.google.com/maps/search/?api=1&amp;query=' + encodeURIComponent(s.address) + '" target="_blank" rel="noopener" aria-label="' + esc(t.route.replace('%s', s.venue + ', ' + s.towns)) + '">' + name + '</a>' : '';
        var langs = s.languages.map(function (l) { return t.languages[l] || l; }).join(' + ');
        return '<li><b class="time">' + (s.time || '–') + '</b><div class="where"><strong>' + esc(s.towns) + '</strong>' + place + '</div><div class="who">' + esc(s.preacher || t.noService) +
          (langs ? '<span>' + esc(langs) + '</span>' : '') + (s.notes ? '<span>' + esc(s.notes) + '</span>' : '') + (s.online ? '<a class="online" href="#online">' + esc(t.online) + '</a>' : '') + '</div></li>';
      }).join('');
      return '<div class="day" id="day-' + i + '"' + (i ? ' hidden' : '') + '><h3' + (d.name ? '' : ' class="unseen"') + '>' + esc(d.name || d.label) + '</h3><ul style="--n:' + Math.max(3, Math.min(7, d.services.length)) + '">' + items + '</ul></div>';
    }).join('');
    return '<div class="services-head"><h2 id="services-title">' + esc(t.services) + '</h2><div class="dates">' + buttons + '</div></div>' + days;
  }

  root.GkinRoster = { parse: parse, upcoming: upcoming, render: render };

  if (typeof document === 'undefined') return;

  var box = document.querySelector('[data-roster]');
  if (!box) return;
  var texts = JSON.parse(box.dataset.texts);

  box.addEventListener('click', function (e) {
    var button = e.target.closest('.dates button');
    if (!button) return;
    box.querySelectorAll('.dates button').forEach(function (other) {
      other.setAttribute('aria-pressed', String(other === button));
      document.getElementById(other.getAttribute('aria-controls')).hidden = other !== button;
    });
  });

  // Without a web server (a file opened from disk) this fails and the built-in list stays.
  fetch(box.dataset.roster).then(function (r) { return r.ok ? r.text() : Promise.reject(); }).then(function (html) {
    var dates = upcoming(parse(html), 3);
    box.hidden = !dates.length;
    if (dates.length) box.querySelector('.wrap').innerHTML = render(dates, texts);
    document.dispatchEvent(new Event('gkin:roster'));
  }).catch(function () {});
})(typeof globalThis !== 'undefined' ? globalThis : window);
