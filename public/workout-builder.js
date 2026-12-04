import { parseZwo } from './zwo.js';
import { clock } from './ride.js';
import { drawProfile, profileCeiling } from './workout-profiles.js';

const types = {
  SteadyState: {name: 'Steady effort', fields: ['Duration', 'Power', 'Cadence']},
  Warmup: {name: 'Warm-up', fields: ['Duration', 'PowerLow', 'PowerHigh', 'Cadence']},
  Ramp: {name: 'Ramp', fields: ['Duration', 'PowerLow', 'PowerHigh', 'Cadence']},
  IntervalsT: {name: 'Repeated intervals', fields: ['Repeat', 'OnDuration', 'OnPower', 'Cadence', 'OffDuration', 'OffPower', 'CadenceResting']},
  FreeRide: {name: 'Free ride', fields: ['Duration', 'Cadence']},
  Cooldown: {name: 'Cool-down', fields: ['Duration', 'PowerLow', 'PowerHigh', 'Cadence']}
};

const fields = {
  Duration: {label: 'Duration', kind: 'time', value: '5:00'},
  OnDuration: {label: 'Effort time', kind: 'time', value: '1:00'},
  OffDuration: {label: 'Recovery time', kind: 'time', value: '1:00'},
  Power: {label: 'Target', kind: 'power', value: 75},
  PowerLow: {label: 'Start', kind: 'power', value: 50},
  PowerHigh: {label: 'Finish', kind: 'power', value: 75},
  OnPower: {label: 'Effort', kind: 'power', value: 105},
  OffPower: {label: 'Recovery', kind: 'power', value: 55},
  Repeat: {label: 'Repeats', kind: 'count', value: 4},
  Cadence: {label: 'Cadence', kind: 'cadence', value: ''},
  CadenceResting: {label: 'Recovery cadence', kind: 'cadence', value: ''}
};

function makeField(key, type, previous) {
  const field = fields[key];
  const label = document.createElement('label');
  const input = document.createElement('input');
  input.name = key;
  input.required = field.kind !== 'cadence';
  if (field.kind === 'time') {
    label.textContent = field.label + ' (m:ss)';
    input.pattern = '[0-9]{1,4}:[0-5][0-9]';
    input.placeholder = '5:00';
  } else {
    input.type = 'number';
    label.textContent = field.label;
    input.step = field.kind === 'power' ? '0.1' : '1';
    input.min = field.kind === 'power' ? '0' : '1';
    input.max = field.kind === 'cadence' ? '250' : '500';
    if (field.kind === 'power') label.textContent += ' (% FTP)';
    if (field.kind === 'cadence') {
      label.textContent = type === 'IntervalsT' && key === 'Cadence' ? 'Effort cadence' : field.label;
      label.textContent += ' (rpm)';
      input.placeholder = 'Optional';
    }
  }
  const cooling = type === 'Cooldown' ? {PowerLow: 65, PowerHigh: 45} : {};
  input.value = previous[key] ?? cooling[key] ?? field.value;
  label.append(input);
  return label;
}

function makeBlock(doc, row, index) {
  const type = row.querySelector('select').value;
  const block = doc.createElement(type);
  for (const input of row.querySelectorAll('input')) {
    const field = fields[input.name];
    if (!input.required && !input.value && !input.validity.badInput) continue;
    const prefix = 'Section ' + (index + 1) + ' · ' + field.label;
    if (!input.validity.valid) {
      const hint = field.kind === 'time' ? 'use minutes and seconds, like 2:30.' :
        'enter a value from ' + input.min + ' to ' + input.max + '.';
      throw new Error(prefix + ' — ' + hint);
    }
    let value = input.valueAsNumber;
    if (field.kind === 'time') {
      const [minutes, seconds] = input.value.split(':').map(Number);
      value = minutes * 60 + seconds;
      if (!value || value > 86400) throw new Error(prefix + ' must be 0:01 to 1440:00.');
    } else if (field.kind === 'power') {
      value = Number((value / 100).toFixed(3));
    }
    block.setAttribute(input.name, String(value));
  }
  if (type === 'Cooldown' && Number(block.getAttribute('PowerHigh')) > Number(block.getAttribute('PowerLow'))) {
    throw new Error('Section ' + (index + 1) + ' · End the cool-down at or below its starting power.');
  }
  return block;
}

export function initWorkoutBuilder(saveWorkout) {
  const el = id => document.getElementById(id);
  const dialog = el('workoutBuilder'), form = el('builderForm'), steps = el('builderSteps');
  const message = el('builderMessage'), name = el('builderName');
  let saving = false;

  function draftXml() {
    const doc = document.implementation.createDocument(null, 'workout_file');
    const title = doc.createElement('name');
    title.textContent = name.value.trim() || 'Workout';
    const sport = doc.createElement('sportType');
    sport.textContent = 'bike';
    const program = doc.createElement('workout');
    [...steps.children].forEach((row, i) => program.append(makeBlock(doc, row, i)));
    doc.documentElement.append(title, sport, program);
    return new XMLSerializer().serializeToString(doc);
  }

  function preview() {
    try {
      const xml = draftXml();
      const workout = parseZwo(xml, 'Workout.zwo');
      const count = workout.sections.length;
      el('builderStats').textContent = count + (count === 1 ? ' section' : ' sections');
      el('builderDuration').textContent = clock(workout.duration);
      el('builderChart').replaceChildren(drawProfile(workout, profileCeiling([workout]), 'builder-free'));
      message.textContent = '';
      return xml;
    } catch (error) {
      el('builderChart').replaceChildren();
      el('builderStats').textContent = '';
      el('builderDuration').textContent = '—';
      message.textContent = error.message;
      return null;
    }
  }

  function updateOrder() {
    [...steps.children].forEach((row, i) => {
      row.querySelector('legend').textContent = 'Section ' + (i + 1);
      row.querySelector('[data-action="up"]').disabled = i === 0;
      row.querySelector('[data-action="down"]').disabled = i === steps.children.length - 1;
      row.querySelector('[data-action="remove"]').disabled = steps.children.length === 1;
    });
    preview();
  }

  function addStep() {
    const row = document.createElement('fieldset');
    row.className = 'builder-step';
    row.innerHTML = '<legend></legend><div class="step-head"><label>Section type<select></select></label><div class="step-actions"><button type="button" data-action="up" aria-label="Move section up">↑</button><button type="button" data-action="down" aria-label="Move section down">↓</button><button type="button" data-action="remove">Remove</button></div></div><div class="step-fields"></div>';
    const select = row.querySelector('select');
    Object.entries(types).forEach(([key, type]) => select.add(new Option(type.name, key)));
    function changeType() {
      const group = row.querySelector('.step-fields');
      const previous = Object.fromEntries([...group.querySelectorAll('input')].map(input => [input.name, input.value]));
      // Cool-downs have descending defaults. Preserve duration and cadence across type changes.
      if (select.value === 'Cooldown') { delete previous.PowerLow; delete previous.PowerHigh; }
      group.replaceChildren(...types[select.value].fields.map(key => makeField(key, select.value, previous)));
    }
    changeType();
    select.onchange = () => { changeType(); preview(); };
    steps.append(row);
    updateOrder();
    return select;
  }

  steps.onclick = event => {
    const action = event.target.dataset.action;
    if (!action) return;
    const row = event.target.closest('.builder-step');
    let focusRow = row;
    if (action === 'up') steps.insertBefore(row, row.previousElementSibling);
    if (action === 'down') steps.insertBefore(row.nextElementSibling, row);
    if (action === 'remove') {
      focusRow = row.nextElementSibling || row.previousElementSibling;
      row.remove();
    }
    updateOrder();
    focusRow.querySelector('select').focus();
  };
  form.oninput = event => { if (event.target.matches('input')) preview(); };
  el('addStep').onclick = () => {
    const select = addStep();
    select.focus({preventScroll: true});
    select.closest('.builder-step').scrollIntoView({block: 'start'});
  };
  el('buildWorkout').onclick = () => {
    if (!steps.children.length) addStep();
    dialog.showModal();
    name.focus();
  };
  el('builderClose').onclick = () => dialog.close();
  dialog.oncancel = event => { if (saving) event.preventDefault(); };
  form.onsubmit = async event => {
    event.preventDefault();
    if (saving) return;
    if (!name.value.trim()) {
      message.textContent = 'Give the workout a name.';
      name.focus();
      return;
    }
    const xml = preview();
    if (!xml) return;
    const stem = name.value.trim().replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 60) || 'Workout';
    saving = true;
    el('addStep').disabled = el('builderFields').disabled = el('builderClose').disabled = el('builderSave').disabled = true;
    try {
      await saveWorkout(xml, stem + '.zwo');
      dialog.close();
      name.value = '';
      steps.replaceChildren();
    } catch (error) { message.textContent = error.message; }
    finally {
      saving = false;
      el('addStep').disabled = el('builderFields').disabled = el('builderClose').disabled = el('builderSave').disabled = false;
    }
  };
}
