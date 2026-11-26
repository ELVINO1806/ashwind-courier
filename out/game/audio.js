// audio.js — all sound is synthesized with WebAudio; no audio files, no network.
// Engine hum follows throttle and speed; beeps and chimes mark job events.
export function createAudio() {
  const audio = {
    ctx: null, engineOsc: null, engineOsc2: null, engineGain: null,
    windGain: null, started: false, muted: false,
  };
  return audio;
}

export function startAudio(audio) {
  if (audio.started) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audio.ctx = new Ctx();
    audio.engineOsc = audio.ctx.createOscillator();
    audio.engineOsc.type = 'sawtooth';
    audio.engineOsc.frequency.value = 55;
    audio.engineOsc2 = audio.ctx.createOscillator();
    audio.engineOsc2.type = 'square';
    audio.engineOsc2.frequency.value = 110;
    audio.engineGain = audio.ctx.createGain();
    audio.engineGain.gain.value = 0.0;
    const filter = audio.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    audio.engineOsc.connect(filter);
    audio.engineOsc2.connect(filter);
    filter.connect(audio.engineGain);
    audio.engineGain.connect(audio.ctx.destination);
    audio.engineOsc.start();
    audio.engineOsc2.start();
    audio.started = true;
  } catch (err) {
    audio.started = false;
  }
}

// Engine pitch and volume follow throttle (0..1) and speed (m/s).
export function updateEngineSound(audio, throttle, speed) {
  if (!audio.started || !audio.ctx) return;
  const t = audio.ctx.currentTime;
  const freq = 48 + throttle * 70 + speed * 0.55;
  audio.engineOsc.frequency.setTargetAtTime(freq, t, 0.08);
  audio.engineOsc2.frequency.setTargetAtTime(freq * 2.02, t, 0.08);
  const vol = 0.015 + throttle * 0.05 + Math.min(0.03, speed * 0.0004);
  audio.engineGain.gain.setTargetAtTime(vol, t, 0.1);
}

function tone(audio, freq, dur, type, vol, when) {
  if (!audio.started || !audio.ctx) return;
  const t0 = audio.ctx.currentTime + (when || 0);
  const osc = audio.ctx.createOscillator();
  osc.type = type || 'sine';
  osc.frequency.value = freq;
  const gain = audio.ctx.createGain();
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(vol || 0.12, t0 + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  osc.connect(gain);
  gain.connect(audio.ctx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

export function playRingChime(audio) {
  tone(audio, 880, 0.18, 'sine', 0.14, 0);
  tone(audio, 1318, 0.28, 'sine', 0.12, 0.09);
}

export function playDeliverChime(audio) {
  tone(audio, 659, 0.16, 'triangle', 0.14, 0);
  tone(audio, 988, 0.22, 'triangle', 0.14, 0.1);
  tone(audio, 1318, 0.3, 'triangle', 0.12, 0.2);
}

export function playThud(audio) {
  tone(audio, 90, 0.3, 'sawtooth', 0.2, 0);
  tone(audio, 55, 0.4, 'sine', 0.22, 0.02);
}

export function playWarningBeep(audio) {
  tone(audio, 1180, 0.09, 'square', 0.06, 0);
}

export function stopEngineSound(audio) {
  if (!audio.started || !audio.engineGain || !audio.ctx) return;
  audio.engineGain.gain.setTargetAtTime(0, audio.ctx.currentTime, 0.1);
}
