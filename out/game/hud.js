// hud.js — the cockpit readouts: altitude, speed, heading, throttle, fuel and
// damage, plus a drawn artificial horizon and a scrolling message feed.
// Everything updates from flight + mission state once per frame.
import { headingDegrees, altitudeAgl } from './flight.js';
import { missionTitle } from './missions.js';

export function createHud() {
  const horizon = document.getElementById('horizon');
  const hud = {
    alt: document.getElementById('hud-alt'),
    spd: document.getElementById('hud-spd'),
    hdg: document.getElementById('hud-hdg'),
    thr: document.getElementById('hud-thr'),
    score: document.getElementById('hud-score'),
    sortie: document.getElementById('hud-sortie'),
    missionTitle: document.getElementById('mission-title'),
    missionText: document.getElementById('mission-text'),
    missionSub: document.getElementById('mission-sub'),
    fuelVal: document.getElementById('fuel-val'),
    fuelBar: document.querySelector('#fuelbar > div'),
    damageVal: document.getElementById('damage-val'),
    damageBar: document.querySelector('#damagebar > div'),
    thrVal: document.getElementById('thr-val'),
    thrBar: document.querySelector('#throttlebar > div'),
    feed: document.getElementById('feed'),
    warn: document.getElementById('warn'),
    overlay: document.getElementById('overlay'),
    overlayTitle: document.querySelector('#overlay h1'),
    overlaySub: document.getElementById('overlay-sub'),
    startBtn: document.getElementById('startbtn'),
    horizon,
    horizonCtx: horizon.getContext('2d'),
    lastFeedKey: '',
    warnUntil: 0,
  };
  return hud;
}

// Draw the artificial horizon: sky/ground split by pitch, rotated by roll,
// with a fixed aircraft symbol and a heading tape along the top.
export function drawHorizon(hud, flight) {
  const ctx = hud.horizonCtx;
  const W = 150;
  const H = 150;
  const cx = W / 2;
  const cy = H / 2;
  ctx.clearRect(0, 0, W, H);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, 71, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-flight.roll);
  const pitchPx = Math.max(-60, Math.min(60, flight.pitch * 90));
  ctx.translate(0, pitchPx);
  // Sky half and ground half.
  ctx.fillStyle = '#2f7fc4';
  ctx.fillRect(-90, -160, 180, 160);
  ctx.fillStyle = '#8a5a2e';
  ctx.fillRect(-90, 0, 180, 160);
  // Horizon line and pitch ladder.
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-90, 0);
  ctx.lineTo(90, 0);
  ctx.stroke();
  ctx.lineWidth = 1;
  for (const d of [-30, -15, 15, 30]) {
    ctx.beginPath();
    ctx.moveTo(-22, d);
    ctx.lineTo(22, d);
    ctx.stroke();
  }
  ctx.restore();
  // Fixed aircraft symbol: wings + dot, always level in the frame.
  ctx.strokeStyle = '#ffd27a';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx - 34, cy);
  ctx.lineTo(cx - 10, cy);
  ctx.moveTo(cx + 10, cy);
  ctx.lineTo(cx + 34, cy);
  ctx.moveTo(cx, cy - 4);
  ctx.lineTo(cx, cy + 4);
  ctx.stroke();
  ctx.fillStyle = '#ffd27a';
  ctx.beginPath();
  ctx.arc(cx, cy, 3, 0, Math.PI * 2);
  ctx.fill();
  // Heading tape along the bottom edge.
  ctx.fillStyle = 'rgba(6, 22, 34, 0.75)';
  ctx.fillRect(8, H - 22, W - 16, 18);
  ctx.fillStyle = '#bfe6ff';
  ctx.font = 'bold 11px Verdana, sans-serif';
  ctx.textAlign = 'center';
  const hdg = Math.round(headingDegrees(flight));
  ctx.fillText(String(hdg).padStart(3, '0') + '°', cx, H - 9);
  // Bezel glow.
  ctx.strokeStyle = 'rgba(160, 220, 255, 0.9)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 71, 0, Math.PI * 2);
  ctx.stroke();
}

function renderFeed(hud, missions) {
  const key = missions.log.map((l) => l.text).join('|');
  if (key === hud.lastFeedKey) return;
  hud.lastFeedKey = key;
  hud.feed.innerHTML = '';
  hud.feed.style.display = missions.log.length ? 'block' : 'none';
  for (const item of missions.log) {
    const div = document.createElement('div');
    div.className = 'f-item' + (item.kind === 'good' ? ' f-good' : item.kind === 'bad' ? ' f-bad' : '');
    div.textContent = item.text;
    hud.feed.appendChild(div);
  }
}

export function updateHud(hud, flight, missions, started, now) {
  hud.alt.textContent = String(Math.round(altitudeAgl(flight)));
  hud.spd.textContent = String(Math.round(flight.speed * 3.6));
  hud.hdg.textContent = String(Math.round(headingDegrees(flight))).padStart(3, '0') + '°';
  hud.thr.textContent = String(Math.round(flight.throttle * 100)) + '%';
  hud.score.textContent = String(missions.score);
  hud.sortie.textContent = 'SORTIE ' + missions.sortie;
  hud.missionTitle.textContent = missionTitle(missions);
  hud.missionText.textContent = missions.message;
  hud.missionSub.textContent = missions.sub;
  hud.fuelVal.textContent = String(Math.round(flight.fuel)) + '%';
  hud.fuelBar.style.width = Math.max(0, flight.fuel) + '%';
  hud.damageVal.textContent = String(Math.round(flight.damage)) + '%';
  hud.damageBar.style.width = Math.max(0, flight.damage) + '%';
  hud.thrVal.textContent = String(Math.round(flight.throttle * 100)) + '%';
  hud.thrBar.style.width = Math.round(flight.throttle * 100) + '%';
  drawHorizon(hud, flight);
  renderFeed(hud, missions);

  // Warnings: low fuel, heavy damage, stall — flash the red banner.
  let warnText = '';
  if (missions.ended) warnText = '';
  else if (flight.fuel < 20 && flight.fuel > 0) warnText = 'LOW FUEL — LAND SOON';
  else if (flight.damage > 60) warnText = 'HEAVY DAMAGE';
  else if (flight.speed < 24 && flight.airborne) warnText = 'STALL — NOSE DOWN, POWER UP';
  if (warnText) {
    hud.warn.textContent = warnText;
    hud.warn.style.display = 'block';
    hud.warn.style.opacity = now % 900 < 450 ? '1' : '0.45';
  } else {
    hud.warn.style.display = 'none';
  }
  void started;
}

// Show the start / game-over overlay. `mode` is 'start', 'over' or 'hide'.
export function showOverlay(hud, mode, title, body) {
  if (mode === 'hide') {
    hud.overlay.style.display = 'none';
    return;
  }
  hud.overlay.style.display = 'flex';
  if (title) hud.overlayTitle.textContent = title;
  if (body) hud.overlaySub.textContent = body;
  hud.startBtn.textContent = mode === 'over' ? 'FLY AGAIN' : 'TAKE OFF';
}
