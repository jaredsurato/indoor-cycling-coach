export function initAudioLevels(music, voice) {
  const controls = ['coachLevel', 'musicLevel', 'cueMusicLevel'].map(id => document.getElementById(id));
  let speaking = false;
  const apply = () => {
    const [coach, base, during] = controls.map(input => Number(input.value) / 100);
    voice.setVolume(coach);
    music.setVolume(base * (speaking && coach > 0 ? during : 1));
    for (const input of controls) document.getElementById(input.id + 'Value').value = input.value + '%';
  };
  for (const input of controls) {
    const key = 'cycling-coach.' + input.id;
    try {
      const saved = localStorage.getItem(key);
      if (saved !== null && /^\d{1,3}$/.test(saved) && Number(saved) <= 100) input.value = saved;
    } catch {}
    input.oninput = () => {
      apply();
      try { localStorage.setItem(key, input.value); } catch {}
    };
  }
  apply();
  return active => { speaking = active; apply(); };
}
