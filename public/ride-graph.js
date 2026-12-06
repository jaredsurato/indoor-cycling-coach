import { drawProfile } from './workout-profiles.js';

const svgNS = 'http://www.w3.org/2000/svg';

// Each trace uses ride seconds on x and its own unit on y. Small paths keep
// appending a point cheap, even near the end of a long ride.
class Trace {
  constructor(svg) {
    this.svg = svg;
    this.reset();
  }

  reset() {
    this.svg.replaceChildren();
    this.previous = null;
    this.path = null;
    this.count = 0;
    this.peak = 0;
  }

  breakLine() { this.previous = null; }

  add(second, value) {
    if (value == null) {
      this.previous = null;
      return;
    }
    value = Math.max(0, value);
    this.peak = Math.max(this.peak, value);
    const point = second + ' ' + -value;
    if (!this.path || this.count === 120) {
      this.path = document.createElementNS(svgNS, 'path');
      this.svg.append(this.path);
      this.commands = this.previous ? 'M' + this.previous : '';
      this.count = 0;
    }
    this.commands += this.previous ? 'L' + point : 'M' + point + 'l0 0';
    this.path.setAttribute('d', this.commands);
    this.previous = point;
    this.count++;
  }

  scale(duration, maximum) {
    this.svg.setAttribute('viewBox', '0 ' + -maximum + ' ' + duration + ' ' + maximum);
  }
}

export class RideGraph {
  constructor(root) {
    this.root = root;
    this.chart = root.querySelector('#rideChart');
    this.power = new Trace(root.querySelector('#powerTrace'));
    this.heart = new Trace(root.querySelector('#heartTrace'));
  }

  reset(workout, ceiling, ftp) {
    this.workout = workout;
    this.ceiling = ceiling;
    this.power.reset();
    this.heart.reset();
    this.second = -1;
    this.targetCeiling = null;
    this.powerMax = this.heartMax = null;
    this.setScale(ftp);
  }

  breakLines() {
    this.power.breakLine();
    this.heart.breakLine();
  }

  record(time, watts, bpm, ftp) {
    const second = Math.floor(time);
    if (second === this.second) return;
    if (second !== this.second + 1) this.breakLines();
    this.second = second;
    this.power.add(second, watts);
    this.heart.add(second, bpm);
    this.setScale(ftp);
  }

  setScale(ftp) {
    const plannedMax = ftp ? ftp * this.ceiling / 100 : 250;
    const powerMax = 25 * Math.ceil(Math.max(plannedMax, this.power.peak) / 25);
    const heartMax = 20 * Math.ceil(Math.max(200, this.heart.peak) / 20);
    const targetCeiling = ftp ? powerMax * 100 / ftp : this.ceiling;
    if (targetCeiling !== this.targetCeiling) {
      this.targetCeiling = targetCeiling;
      this.chart.replaceChildren(drawProfile(this.workout, targetCeiling, 'ride-free-stripes'));
    }
    const targetLabel = ftp ? 'Target power' : 'Target 0–' + this.ceiling + '% FTP';
    if (targetLabel !== this.targetLabel) {
      this.targetLabel = targetLabel;
      this.root.querySelector('#graphTarget').textContent = targetLabel;
    }
    if (powerMax !== this.powerMax) {
      this.powerMax = powerMax;
      this.power.scale(this.workout.duration, powerMax);
      this.root.querySelector('#graphPower').textContent = 'Power 0–' + powerMax + ' W';
    }
    if (heartMax !== this.heartMax) {
      this.heartMax = heartMax;
      this.heart.scale(this.workout.duration, heartMax);
      this.root.querySelector('#graphHeart').textContent = 'Heart rate 0–' + heartMax + ' bpm';
    }
  }
}
