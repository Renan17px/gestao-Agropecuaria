/**
 * Posição do sol (algoritmo simplificado da NOAA, erro < 1° para 1950–2050).
 * Azimute em graus a partir do norte, no sentido horário; elevação em graus acima do horizonte.
 */
export function sunPosition(date: Date, lat: number, lon: number): { azimuth: number; elevation: number } {
  const rad = Math.PI / 180;
  const jd = date.getTime() / 86400000 + 2440587.5;
  const t = (jd - 2451545) / 36525;
  const l0 = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
  const m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const c = Math.sin(m * rad) * (1.914602 - t * (0.004817 + 0.000014 * t)) + Math.sin(2 * m * rad) * (0.019993 - 0.000101 * t) + Math.sin(3 * m * rad) * 0.000289;
  const trueLong = l0 + c;
  const omega = 125.04 - 1934.136 * t;
  const lambda = trueLong - 0.00569 - 0.00478 * Math.sin(omega * rad);
  const eps0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * rad);
  const decl = Math.asin(Math.sin(eps * rad) * Math.sin(lambda * rad));
  const y = Math.tan((eps / 2) * rad) ** 2;
  const eqTime =
    (4 / rad) *
    (y * Math.sin(2 * l0 * rad) - 2 * e * Math.sin(m * rad) + 4 * e * y * Math.sin(m * rad) * Math.cos(2 * l0 * rad) - 0.5 * y * y * Math.sin(4 * l0 * rad) - 1.25 * e * e * Math.sin(2 * m * rad));
  const minutesUtc = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
  const trueSolar = (((minutesUtc + eqTime + 4 * lon) % 1440) + 1440) % 1440;
  let ha = trueSolar / 4 - 180;
  if (ha < -180) ha += 360;
  const latR = lat * rad;
  const cosZen = Math.sin(latR) * Math.sin(decl) + Math.cos(latR) * Math.cos(decl) * Math.cos(ha * rad);
  const zen = Math.acos(Math.max(-1, Math.min(1, cosZen)));
  const elevation = 90 - zen / rad;
  const az = Math.atan2(Math.sin(ha * rad), Math.cos(ha * rad) * Math.sin(latR) - Math.tan(decl) * Math.cos(latR)) / rad + 180;
  return { azimuth: ((az % 360) + 360) % 360, elevation };
}

/** Fuso aproximado pela longitude (no Brasil acerta: -45° → UTC-3, -60° → UTC-4). */
export function utcOffsetHours(lon: number): number {
  return Math.round(lon / 15);
}

/** Data/hora local da fazenda (dia "AAAA-MM-DD", hora decimal) em Date UTC. */
export function farmLocalTime(day: string, hour: number, lon: number): Date {
  const [y, mo, d] = day.split("-").map(Number);
  const h = Math.floor(hour);
  const min = Math.round((hour - h) * 60);
  return new Date(Date.UTC(y, mo - 1, d, h - utcOffsetHours(lon), min));
}
