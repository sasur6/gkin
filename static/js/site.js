(() => {
  // Mobile menu
  const button = document.querySelector('.menu-button');
  const nav = document.getElementById('main-menu');
  const list = nav && nav.querySelector('ul');

  if (button && list) {
    const toggle = (open) => {
      button.setAttribute('aria-expanded', String(open));
      nav.classList.toggle('open', open);
    };
    button.addEventListener('click', () => toggle(button.getAttribute('aria-expanded') !== 'true'));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && nav.classList.contains('open')) {
        toggle(false);
        button.focus();
      }
    });

    // Desktop: menu items that do not fit move into a "More" list.
    const more = document.createElement('li');
    more.className = 'more-items';
    more.innerHTML = '<details><summary></summary><ul></ul></details>';
    more.querySelector('summary').textContent = nav.dataset.more;
    const details = more.firstChild;
    const extra = more.querySelector('ul');
    const items = [...list.children];
    const wide = matchMedia('(min-width: 1000px)');

    const fit = () => {
      details.open = false;
      items.forEach((item) => list.append(item));
      more.remove();
      if (!wide.matches || list.scrollWidth <= nav.clientWidth) return;
      list.append(more);
      while (list.scrollWidth > nav.clientWidth && list.children.length > 2) {
        extra.prepend(more.previousElementSibling);
      }
    };
    let width = 0;
    new ResizeObserver(() => {
      if (innerWidth !== width) {
        width = innerWidth;
        fit();
      }
    }).observe(document.documentElement);
    if (document.fonts) document.fonts.ready.then(fit);
    document.addEventListener('click', (e) => {
      if (!more.contains(e.target)) details.open = false;
    });
    details.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        details.open = false;
        details.firstChild.focus();
      }
    });
  }

  // E-mail addresses are kept out of the page source, against spam
  document.querySelectorAll('a[data-u]').forEach((a) => {
    const address = atob(a.dataset.u) + '@' + atob(a.dataset.d);
    a.href = 'mailto:' + address;
    if (a.textContent.includes('[at]')) a.textContent = address;
  });

  // Filter on list pages
  const filter = document.getElementById('filter');
  if (filter) {
    const rows = [...document.querySelectorAll('.list li')];
    const texts = rows.map((row) => row.textContent.toLowerCase());
    filter.addEventListener('input', () => {
      const words = filter.value.toLowerCase().split(/\s+/).filter(Boolean);
      rows.forEach((row, i) => { row.hidden = !words.every((word) => texts[i].includes(word)); });
      document.querySelectorAll('.list section').forEach((year) => { year.hidden = !year.querySelector('li:not([hidden])'); });
    });
  }
})();
