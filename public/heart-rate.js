// Heart Rate Measurement uses bit 0 to distinguish 8-bit and 16-bit BPM.
export function heartRateBpm(view) {
  if (!view || view.byteLength < 2) return null;
  const flags = view.getUint8(0);
  if ((flags & 6) === 4) return null; // Sensor reports poor skin contact.
  if (flags & 1) return view.byteLength >= 3 ? view.getUint16(1, true) || null : null;
  return view.getUint8(1) || null;
}

export async function connectHeartRate(onReading, onLoss) {
  if (!navigator.bluetooth) throw new Error('Open Cycling Coach in Chrome on localhost or HTTPS to pair a heart-rate monitor.');
  const device = await navigator.bluetooth.requestDevice({filters: [{services: ['heart_rate']}]});
  let measurement;
  function receive(event) { onReading(heartRateBpm(event.target.value)); }
  function detach() {
    measurement?.removeEventListener('characteristicvaluechanged', receive);
    device.removeEventListener('gattserverdisconnected', lost);
  }
  function lost() { detach(); onLoss(); }
  function disconnect() { detach(); device.gatt.disconnect(); }
  device.addEventListener('gattserverdisconnected', lost);
  try {
    const server = await device.gatt.connect();
    const service = await server.getPrimaryService('heart_rate');
    measurement = await service.getCharacteristic('heart_rate_measurement');
    measurement.addEventListener('characteristicvaluechanged', receive);
    await measurement.startNotifications();
    if (!device.gatt.connected) throw new Error('Heart-rate monitor disconnected. Try connecting again.');
    return {name: device.name || 'Heart-rate monitor', disconnect};
  } catch (error) { disconnect(); throw error; }
}
