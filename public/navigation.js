const titles = {plan:'Training plan', workouts:'Workouts', ride:'Ride', history:'Ride history', music:'Music library', equipment:'Equipment'};
const oldLinks = {'#studio':'ride', '#library':'music', '#history':'history'};

export function initNavigation(onChange) {
  let current;
  function readPage() {
    const requested = new URLSearchParams(location.search).get('view') ?? oldLinks[location.hash];
    return Object.hasOwn(titles, requested) ? requested : 'plan';
  }
  function display(page, focus) {
    current = page;
    for (const panel of document.querySelectorAll('[data-page]')) panel.hidden = panel.dataset.page !== page;
    for (const link of document.querySelectorAll('nav [data-view]')) {
      if (link.dataset.view === page) link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    }
    document.title = titles[page] + ' · Cycling Coach';
    if (focus) {
      onChange();
      document.getElementById('mainContent').focus({preventScroll:true});
      window.scrollTo(0, 0);
    }
  }
  function go(page) {
    if (page !== current) history.pushState(null, '', page === 'plan' ? location.pathname : '?view=' + page);
    display(page, true);
  }
  document.addEventListener('click', event => {
    const link = event.target.closest('a[data-view]');
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    go(link.dataset.view);
  });
  window.addEventListener('popstate', () => display(readPage(), true));
  display(readPage(), false);
  return {go, get current() { return current; }};
}
