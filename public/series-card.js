import { nextClass, seriesClasses } from './class-series.js';
import { renderSeriesOverview } from './series-overview.js';
import { drawProfile, profileCeiling } from './workout-profiles.js';

export function initSeriesCard(openClass) {
  const el = id => document.getElementById(id);
  const frequency = el('seriesFrequency'), button = el('openClass'), feedback = el('classFeedback');
  const status = el('seriesStatus');
  const lengthSelect = el('seriesLength');
  let rides, weekly, length, next, last, version = 0;
  const overview = el('seriesOverview');
  const weeks = el('planWeeks');
  const pastRide = el('pastRide');
  function placeFeedback() {
    const atSummary = !el('history').hidden && last && pastRide.value === last.id;
    const parent = el(atSummary ? 'historyFeedback' : 'planFeedback');
    if (feedback.parentNode !== parent) parent.append(feedback);
  }
  pastRide.addEventListener('change', placeFeedback);
  let actionLabel = '';
  function setRideAction(label, locked) {
    weeks.disabled = locked || lengthSelect.disabled;
    if (label === actionLabel) return;
    actionLabel = label;
    for (const button of weeks.querySelectorAll('button')) button.textContent = label;
  }
  weeks.onclick = event => {
    const button = event.target.closest('button[data-series-id]');
    if (button && !weeks.disabled && !lengthSelect.disabled) openClass(seriesClasses.get(button.dataset.seriesId), true);
  };
  function draw() {
    if (!rides || !weekly) return;
    next = nextClass(rides, weekly, length);
    last = rides.find(ride => seriesClasses.has(ride.seriesId));
    frequency.value = String(weekly);
    lengthSelect.value = length;
    overview.hidden = false;
    renderSeriesOverview(weeks, rides, weekly, length, next, actionLabel);
    el('seriesWeek').textContent = next ? 'Up next  /  Week ' + next.week + ' · Ride ' + next.day : 'Four weeks complete';
    el('seriesName').textContent = next ? next.name : 'You finished the series';
    el('seriesDetail').textContent = next ? Math.round(next.duration / 60) + ' min · ' + next.description : 'Your classes and effort ratings are in Ride history.';
    const previous = next && rides.find(ride => ride.name === next.name && ride.effort && seriesClasses.has(ride.seriesId));
    const previousRating = el('previousRating');
    previousRating.hidden = !previous;
    if (previous) previousRating.textContent = 'Last time, you rated this class “' + previous.effort + '”.';
    button.hidden = !next;
    el('browseWorkouts').hidden = Boolean(next);
    el('nextProfile').hidden = !next;
    el('nextDuration').textContent = next ? next.duration / 60 + ' min' : '';
    el('seriesPreview').replaceChildren(...(next ? [drawProfile(next,profileCeiling([next]),'series-free')] : []));
    feedback.hidden = !last;
    placeFeedback();
    if (last) {
      el('effortQuestion').textContent = 'How did ' + last.name + ' feel?';
      el('lastClass').textContent = 'Last series ride · Week ' + seriesClasses.get(last.seriesId).week +
        (last.seriesComplete ? '' : ' · Ended early') + (last.effort ? ' · ' + last.effort : '');
      for (const b of feedback.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.value === last.effort));
    }
  }
  async function load() {
    const current = ++version;
    try {
      const results = await Promise.all(['/api/rides','/api/rides/series','/api/rides/series-length'].map(async url => {
        const response = await fetch(url,{cache:'no-store'});
        if (!response.ok) throw new Error();
        return response.json();
      }));
      if (current !== version) return;
      [rides, weekly, length] = results;
      draw();
      frequency.disabled = lengthSelect.disabled = false;
      status.textContent = '';
      el('seriesRetry').hidden = true;
    } catch {
      if (current !== version) return;
      status.textContent = 'Could not load series progress from the Mac.';
      if (!rides) {
        el('seriesWeek').textContent = 'Plan unavailable';
        el('seriesName').textContent = 'Choose a library workout';
        el('browseWorkouts').hidden = false;
      }
      el('seriesRetry').hidden = false;
    }
  }
  async function update(path, value) {
    const response = await fetch('/api/rides/' + path, {method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)});
    if (!response.ok) throw new Error();
  }
  async function changeSchedule(path, value) {
    frequency.disabled = lengthSelect.disabled = true;
    try { await update(path, value); await load(); }
    catch {
      draw();
      status.textContent = 'Could not save your series settings. Try again.';
    } finally { frequency.disabled = lengthSelect.disabled = false; }
  }
  frequency.onchange = () => changeSchedule('series', Number(frequency.value));
  lengthSelect.onchange = () => changeSchedule('series-length', lengthSelect.value);
  feedback.onclick = async event => {
    const b = event.target.closest('button');
    if (!b || !last) return;
    feedback.disabled = true;
    const id = last.id;
    el('ratingStatus').textContent = '';
    try {
      await update(id + '/effort', b.value);
      await load();
      if (pastRide.value === id) pastRide.dispatchEvent(new Event('change'));
    } catch { el('ratingStatus').textContent = 'Could not save your effort rating. Try again.'; }
    finally { feedback.disabled = false; }
  };
  button.onclick = () => { if (next && !lengthSelect.disabled) openClass(next); };
  el('seriesRetry').onclick = load;
  window.addEventListener('pageshow', event => { if (event.persisted) load(); });
  load();
  return { refresh: load, setRideAction, placeFeedback };
}
