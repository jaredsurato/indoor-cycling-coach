import { seriesClasses, seriesSchedule } from './class-series.js';
import { drawProfile, profileCeiling } from './workout-profiles.js';
import { clock } from './ride.js';

function text(tag, value) {
  const node = document.createElement(tag);
  node.textContent = value;
  return node;
}

function intervalTable(workout) {
  const table = document.createElement('table');
  table.className = 'series-intervals';
  table.setAttribute('aria-label', workout.name + ' intervals');
  const heading = table.createTHead().insertRow();
  for (const title of ['Interval','Duration','% FTP']) {
    const column = text('th', title);
    column.scope = 'col';
    heading.append(column);
  }
  const body = table.createTBody();
  for (const step of workout.sections) {
    const row = body.insertRow();
    const target = step.endPercent != null && step.endPercent !== step.ftpPercent
      ? step.ftpPercent + ' → ' + step.endPercent : step.ftpPercent;
    for (const value of [step.name, clock(step.seconds), target]) row.insertCell().textContent = value;
  }
  return table;
}

export function renderSeriesOverview(container, rides, weekly, length, next, actionLabel) {
  const schedule = seriesSchedule(weekly, length);
  const ceiling = profileCeiling(schedule);
  const completed = new Set(rides.filter(ride => ride.seriesComplete)
    .map(ride => seriesClasses.get(ride.seriesId)?.slotId));
  const fragment = document.createDocumentFragment();
  for (const week of new Set(schedule.map(workout => workout.week))) {
    const workouts = schedule.filter(workout => workout.week === week);
    const minutes = workouts.reduce((sum,w) => sum + w.duration, 0) / 60;
    const group = document.createElement('section');
    group.className = 'plan-week';
    const heading = text('h3','Week ' + week);
    heading.append(text('small',minutes + ' min total'));
    group.append(heading);
    for (const workout of workouts) {
      const card = document.createElement('article');
      const meta = ['Ride ' + workout.day, workout.duration / 60 + ' min'];
      if (workout === next) {
        meta.push('Up next');
        card.className = 'up-next';
      }
      if (completed.has(workout.slotId)) meta.push('Completed');
      const description = text('p', workout.description);
      const graph = drawProfile(workout, ceiling, 'plan-' + workout.seriesId);
      const title = text('h4', workout.name);
      title.id = 'title-' + workout.seriesId;
      const button = text('button', actionLabel);
      button.type = 'button';
      button.dataset.seriesId = workout.seriesId;
      button.setAttribute('aria-describedby', title.id);
      card.append(text('small', meta.join(' · ')), title, graph, description, button, intervalTable(workout));
      group.append(card);
    }
    fragment.append(group);
  }
  container.replaceChildren(fragment);
}
