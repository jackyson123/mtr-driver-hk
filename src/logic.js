// Pure game logic (unit-tested in tests/logic.test.mjs)
export const STATIONS = ['中環','金鐘','灣仔','銅鑼灣','天后','炮台山','北角','鰂魚涌','太古','西灣河','筲箕灣','杏花邨','柴灣'];
export const STATION_GAP = 650;           // metres between stations
export const LIMIT = 80;                  // km/h line limit
export const stationPos = i => i * STATION_GAP;
// stopping score from metres short(+)/over(-) of the stop mark
export function stopScore(errM) {
  const a = Math.abs(errM);
  if (a <= 2) return { points: 500, grade: '完美停站！🎯' };
  if (a <= 6) return { points: 380, grade: '停得好準 👍' };
  if (a <= 14) return { points: 240, grade: '停站合格' };
  if (a <= 30) return { points: 120, grade: errM > 0 ? '停前咗少少' : '衝過咗少少' };
  return { points: 40, grade: errM > 0 ? '停得太前' : '衝過站！' };
}
// autopilot: target km/h given distance to stop mark, current limit, signal state
export function autopilotTarget(distM, signalRedAhead, redDistM) {
  let target = LIMIT;
  if (distM < 420) target = Math.min(target, Math.max(0, Math.sqrt(2 * 0.62 * Math.max(0, distM - 1)) * 3.6));
  if (signalRedAhead && redDistM < 380) target = Math.min(target, Math.max(0, Math.sqrt(2 * 0.62 * Math.max(0, redDistM - 8)) * 3.6));
  return target;
}
export function notchFromKeys(power, brake, emergency) {
  if (emergency) return -4;
  if (power && !brake) return 4;
  if (brake && !power) return -3;
  return 0;
}
export const INCIDENTS = [
  { id: 'signal', weight: 3, title: '⚠️ 訊號故障', msg: '前方訊號燈故障，停低等候指示，唔好衝紅燈！' },
  { id: 'door', weight: 2, title: '🚪 車門故障', msg: '有度車門關唔實，停站時要撳多下車門掣檢查。' },
  { id: 'alarm', weight: 2, title: '🆘 乘客按咗緊急掣', msg: '有乘客按咗緊急通話掣，減速到 40 以下，下一站職員會處理。' },
  { id: 'slip', weight: 2, title: '🌧️ 路軌濕滑', msg: '落雨路軌濕滑，剎車距離變長，提早收油！' },
  { id: 'power', weight: 1, title: '⚡ 電力短暫下降', msg: '供電短暫下降，加速力減半，耐心啲。' },
];
export function pickIncident(rng = Math.random) {
  const total = INCIDENTS.reduce((s, i) => s + i.weight, 0);
  let r = rng() * total;
  for (const i of INCIDENTS) { if ((r -= i.weight) <= 0) return i; }
  return INCIDENTS[0];
}
export const WEATHERS = [
  { id: 'sun', label: '☀️ 晴天', fog: 900, rain: 0 },
  { id: 'cloud', label: '☁️ 多雲', fog: 650, rain: 0 },
  { id: 'rain', label: '🌧️ 落雨', fog: 380, rain: 1 },
  { id: 'storm', label: '⛈️ 雷雨', fog: 260, rain: 2 },
  { id: 'fog', label: '🌫️ 有霧', fog: 170, rain: 0 },
];
