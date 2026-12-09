import assert from 'node:assert/strict';
import test from 'node:test';
import { seriesClasses, seriesSchedule, nextClass } from '../public/class-series.js';

test('four weeks offer two main classes and an optional third ride each week', () => {
  for (const weekly of [2,3]) {
    const rides = [];
    for (let n=0; n<4*weekly; n++) {
      const workout = nextClass(rides,weekly);
      assert.equal(workout.week, Math.floor(n/weekly)+1);
      assert.equal(workout.day,n%weekly+1);
      assert.ok(workout.sections.every(s => s.cue && s.seconds > 0));
      rides.push({seriesId:workout.seriesId,seriesComplete:true});
    }
    assert.equal(nextClass(rides,weekly),null);
  }
});
test('partial rides, duplicate saves and schedule changes keep the correct next class', () => {
  const [first, second,,fourth] = [...seriesClasses.values()];
  const completed = workout => ({seriesId:workout.seriesId,seriesComplete:true});
  assert.equal(nextClass([{seriesId:first.seriesId,seriesComplete:false}],2),first);
  assert.equal(nextClass([completed(first),completed(first),{name:'Unrelated'}],2),second);
  assert.equal(nextClass([completed(first),completed(second),completed(fourth)],3).week,2);
});

test('riding ahead completes that slot and keeps earlier scheduled rides available', () => {
  const completed = (week, day) => ({seriesId:'four-weeks-v1-' + week + '-' + day + '-hour',
    seriesComplete:true, seriesWeekly:3});
  const records = [completed(4,1), completed(2,1)];
  assert.equal(nextClass(records, 3, 'hour').seriesId, completed(1,1).seriesId);
  records.push(completed(1,1), completed(1,2));
  assert.equal(nextClass(records, 3).slotId, 'four-weeks-v1-1-3');
  records.push({seriesId:'four-weeks-v1-1-3', seriesComplete:true, seriesWeekly:3});
  assert.equal(nextClass(records, 3, 'hour').seriesId, completed(2,2).seriesId);
});

test('main classes include repeated work and recovery, with a matching week-four benchmark', () => {
  for (const ride of seriesClasses.values()) {
    const work = ride.sections.filter(s => s.ftpPercent >= 80);
    if (ride.day === 3) {
      assert.equal(work.length, 0);
      continue;
    }
    assert.ok(ride.duration >= 30 * 60);
    assert.ok(work.length >= 3 && work.reduce((seconds,s) => seconds + s.seconds, 0) >= 12 * 60);
    assert.ok(ride.sections.slice(1,-1).some(s => s.ftpPercent <= 55));
  }
  assert.deepEqual(seriesClasses.get('four-weeks-v1-4-1').sections, seriesClasses.get('four-weeks-v1-1-1').sections);
  const oldRide = {name:'Find your rhythm',seriesId:'four-weeks-v1-1-1',seriesComplete:true,effort:'Easy'};
  assert.equal(nextClass([oldRide],2).name, 'Threshold ladder');
});

test('optional endurance rides grow by ten minutes each week in both class lengths', () => {
  for (const length of ['standard', 'hour']) {
    assert.ok(seriesSchedule(2, length).every(ride => ride.day !== 3));
    const optional = seriesSchedule(3, length).filter(ride => ride.day === 3);
    assert.deepEqual(optional.map(ride => ride.duration / 60), [30, 40, 50, 60]);
    for (const ride of optional) {
      assert.deepEqual(ride.sections.map(s => [s.seconds, s.ftpPercent, s.endPercent, s.cueName]), [
        [300, 45, 60, 'Warm-up'], [ride.duration - 600, 60, undefined, 'Endurance'], [300, 60, 45, 'Cool-down']
      ]);
    }
  }
});

test('hour schedule has eight 60-minute classes with distinct sweet spot and tempo sets', () => {
  const rides = [];
  for (let week = 1; week <= 4; week++) {
    for (let day = 1; day <= 3; day++) {
      const workout = nextClass(rides,3,'hour');
      assert.equal(workout.week,week);
      assert.equal(workout.day,day);
      if (day <= 2) {
        assert.equal(workout.duration, 3600);
        const work = workout.sections.filter(s => s.ftpPercent >= 80);
        assert.ok(work.reduce((sum,s) => sum + s.seconds, 0) >= 30*60);
        if (day === 1) assert.ok(work.every(s => s.seconds >= 540 && s.ftpPercent >= 88 && s.ftpPercent <= 94));
        if (day === 2) assert.ok(work.some(s => s.ftpPercent >= 80 && s.ftpPercent < 88));
        assert.equal(workout.sections[0].name,'Warm-up');
        assert.equal(workout.sections.at(-1).name,'Cool-down');
      }
      rides.push({seriesId:workout.seriesId,seriesComplete:true});
    }
  }
  assert.equal(nextClass(rides,3,'hour'),null);
});

test('both lengths share completion slots while ride IDs distinguish the actual classes', () => {
  const short = nextClass([],2), long = nextClass([],2,'hour');
  assert.notEqual(short.seriesId,long.seriesId);
  assert.equal(short.slotId,long.slotId);
  const records = [{seriesId:short.seriesId,seriesComplete:true}, {seriesId:long.seriesId,seriesComplete:false}];
  const tempo = nextClass(records,2,'hour');
  assert.equal(tempo.name,'Tempo · 3 × 10 min');
  records.push({seriesId:tempo.seriesId,seriesComplete:true});
  assert.equal(nextClass(records,2).name,'Three rising climbs');
});
