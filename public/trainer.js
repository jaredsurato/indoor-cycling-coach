// FTMS fields and control point operands are little-endian.
export function indoorBikeData(view) {
  const flags = view.getUint16(0, true);
  let offset = 2;
  if (!(flags & 1)) offset += 2; // instantaneous speed
  if (flags & 2) offset += 2;
  const sample = {};
  if (flags & 4) { sample.rpm = view.getUint16(offset, true) / 2; offset += 2; }
  if (flags & 8) offset += 2;
  if (flags & 16) offset += 3;
  if (flags & 32) offset += 2;
  if (flags & 64) sample.watts = view.getInt16(offset, true);
  return sample;
}
export function loadCommand(mode, level, range) {
  if (mode === 'grade') {
    const packet = new Uint8Array([0x11, 0, 0, 0, 0, 40, 51]);
    new DataView(packet.buffer).setInt16(3, Math.round(level * 50), true);
    return packet;
  }
  const { min, max, step } = range;
  // Restrict the studio ride to the lowest quarter of the reported brake range.
  const raw = min + Math.round((max - min) * 0.025 * level / step) * step;
  const packet = new Uint8Array(3);
  packet[0] = 4;
  new DataView(packet.buffer).setInt16(1, Math.min(max, raw), true);
  return packet;
}
export function supportedWatts(watts, range) {
  if (!range) return Math.round(watts);
  const { min, max, step } = range;
  const count = Math.round((watts - min) / step);
  const last = Math.floor((max - min) / step);
  return min + step * Math.max(0, Math.min(last, count));
}

async function readRange(service, id) {
  const characteristic = await service.getCharacteristic(id);
  const data = await characteristic.readValue();
  const range = { min: data.getInt16(0, true), max: data.getInt16(2, true), step: data.getUint16(4, true) || 1 };
  if (range.min > range.max) throw new Error('Invalid trainer range.');
  return range;
}

export class Trainer {
  constructor(onSample, onLoss) {
    this.onSample = onSample;
    this.onLoss = onLoss;
    this.lost = () => {
      this.rejectPending?.(new Error('Trainer disconnected.'));
      this.onLoss();
    };
    this.queue = Promise.resolve();
  }
  async connect() {
    if (!navigator.bluetooth) throw new Error('Open this app in Chrome on localhost or HTTPS to pair a trainer.');
    this.device = await navigator.bluetooth.requestDevice({ filters: [{ services: [0x1826] }] });
    this.device.addEventListener('gattserverdisconnected', this.lost);
    try {
      const server = await this.device.gatt.connect();
      const service = await server.getPrimaryService(0x1826);
      const feature = await service.getCharacteristic(0x2acc);
      const targets = (await feature.readValue()).getUint32(4, true);
      if (targets & (1 << 13)) this.mode = 'grade';
      else if (targets & (1 << 2)) {
        this.mode = 'resistance';
        this.range = await readRange(service, 0x2ad6);
      }
      if (targets & (1 << 3)) {
        try { this.powerRange = await readRange(service, 0x2ad8); }
        catch (error) { if (!this.mode) throw error; }
      }
      if (!this.mode && !this.powerRange) throw new Error('This trainer did not report a supported control mode. Check its firmware in the Wahoo app.');
      const data = await service.getCharacteristic(0x2ad2);
      data.addEventListener('characteristicvaluechanged', e => {
        try { this.onSample(indoorBikeData(e.target.value)); } catch { /* Ignore an incomplete sample. */ }
      });
      await data.startNotifications();
      this.point = await service.getCharacteristic(0x2ad9);
      this.point.addEventListener('characteristicvaluechanged', e => this.response?.(e.target.value));
      await this.point.startNotifications();
      await this.command([0]);
    } catch (error) { this.close(); throw error; }
  }
  command(bytes) {
    const send = () => new Promise((resolve, reject) => {
      if (!this.device?.gatt.connected) return reject(new Error('Trainer disconnected.'));
      const finish = error => {
        clearTimeout(timer);
        this.response = this.rejectPending = null;
        if (error) reject(error); else resolve();
      };
      const timer = setTimeout(() => finish(new Error('Trainer did not confirm the command.')), 4000);
      this.rejectPending = finish;
      this.response = view => {
        if (view.byteLength < 3 || view.getUint8(0) !== 0x80 || view.getUint8(1) !== bytes[0]) return;
        const result = view.getUint8(2);
        finish(result === 1 ? null : new Error('Trainer declined control (' + result + '). Close other workout apps and reconnect.'));
      };
      this.point.writeValueWithResponse(Uint8Array.from(bytes)).catch(error => {
        if (this.rejectPending === finish) finish(error);
      });
    });
    const task = this.queue.then(send);
    this.queue = task.catch(() => {});
    return task;
  }
  setLoad(level) { return this.command(loadCommand(this.mode, level, this.range)); }
  setPower(watts) {
    const packet = new Uint8Array(3);
    packet[0] = 0x05;
    new DataView(packet.buffer).setInt16(1, supportedWatts(watts, this.powerRange), true);
    return this.command(packet);
  }
  start() { return this.command([7]); }
  async rest() {
    if (this.mode) await this.setLoad(0);
    else await this.setPower(0);
    await this.command([8, 2]); // Pause
  }
  close() {
    this.device?.removeEventListener('gattserverdisconnected', this.lost);
    this.device?.gatt?.disconnect();
  }
}
