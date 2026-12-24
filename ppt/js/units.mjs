// Polymath Slides: measurements. PowerPoint stores lengths in EMU (English
// Metric Units), text sizes in hundredths of a point and angles in 60,000ths of
// a degree. The screen works in CSS pixels at 96 to the inch.

export const EMU_PER_PIXEL = 9525;
export const EMU_PER_POINT = 12700;
export const EMU_PER_INCH = 914400;
export const EMU_PER_CENTIMETRE = 360000;
export const ANGLE_UNIT = 60000;

export const toPixels = emu => emu / EMU_PER_PIXEL;
export const toEmu = pixels => Math.round(pixels * EMU_PER_PIXEL);
export const pointsToPixels = points => points * 4 / 3;
export const pixelsToPoints = pixels => pixels * 3 / 4;
export const emuToPoints = emu => emu / EMU_PER_POINT;
export const pointsToEmu = points => Math.round(points * EMU_PER_POINT);
export const emuToCentimetres = emu => emu / EMU_PER_CENTIMETRE;
export const centimetresToEmu = centimetres => Math.round(centimetres * EMU_PER_CENTIMETRE);
export const emuToInches = emu => emu / EMU_PER_INCH;
export const inchesToEmu = inches => Math.round(inches * EMU_PER_INCH);
export const degrees = angle => angle / ANGLE_UNIT;
export const toAngle = value => Math.round(value * ANGLE_UNIT);

export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
export const round = (value, places = 2) => {
  const scale = 10 ** places;
  return Math.round(value * scale) / scale;
};
export const normaliseDegrees = value => ((value % 360) + 360) % 360;

// A point turned about a centre, clockwise in degrees (the screen's y runs down).
export function rotatePoint(x, y, centreX, centreY, angle) {
  if (!angle) return { x, y };
  const radians = angle * Math.PI / 180;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  const dx = x - centreX;
  const dy = y - centreY;
  return { x: centreX + dx * cosine - dy * sine, y: centreY + dx * sine + dy * cosine };
}

export function boundsOf(points) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const point of points) {
    left = Math.min(left, point.x);
    top = Math.min(top, point.y);
    right = Math.max(right, point.x);
    bottom = Math.max(bottom, point.y);
  }
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

export function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}
