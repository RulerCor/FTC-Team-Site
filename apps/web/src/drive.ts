// Same orthographic projection as the machined ring. All drawing units are per 1000px square.
export const tilt = (23 * Math.PI) / 180;
export const foreshortening = Math.cos((32 * Math.PI) / 180);

export function bearing(x: number, y: number) {
  const u = x * Math.cos(tilt) + y * Math.sin(tilt);
  const v = y * Math.cos(tilt) - x * Math.sin(tilt);
  return Math.atan2(v, u / foreshortening);
}

export type Drive = { angle: number; energy: number };
export function advance({ angle, energy }: Drive, seconds: number): Drive {
  // Integrate exponentially decaying acceleration between events, independently of refresh rate.
  const dt = Math.max(0, seconds);
  const remaining = energy * Math.exp(-dt / 0.46);
  return { angle: angle + 0.26 * dt + 4.8 * 0.46 * (energy - remaining), energy: remaining };
}

export function boost(state: Drive) {
  return { angle: state.angle, energy: Math.min(1, state.energy + 0.64) };
}
