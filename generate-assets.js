/**
 * Генерирует локальные SVG-ассеты (эмблема, обложки новостей и галереи).
 * Запуск: npm run assets
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assetsDir = path.join(root, 'public', 'assets');
fs.mkdirSync(assetsDir, { recursive: true });

function starPath(cx, cy, outer, inner, points = 5) {
  const coords = [];
  for (let i = 0; i < points * 2; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = (-Math.PI / 2) + (i * Math.PI) / points;
    coords.push(`${(cx + Math.cos(angle) * radius).toFixed(2)},${(cy + Math.sin(angle) * radius).toFixed(2)}`);
  }
  return coords.join(' ');
}

function emblemSvg(size = 128) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="${size}" height="${size}" role="img" aria-label="Эмблема военной полиции">
  <defs>
    <linearGradient id="shieldFill" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#253026"/>
      <stop offset="0.55" stop-color="#131a15"/>
      <stop offset="1" stop-color="#0a0e0b"/>
    </linearGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#f2d692"/>
      <stop offset="0.5" stop-color="#d6b56c"/>
      <stop offset="1" stop-color="#9d7a3a"/>
    </linearGradient>
  </defs>
  <path d="M64 5 L115 23 V61 C115 90 93 112 64 123 C35 112 13 90 13 61 V23 Z" fill="url(#shieldFill)" stroke="url(#gold)" stroke-width="4" stroke-linejoin="round"/>
  <path d="M64 15 L105 29.5 V60 C105 83 88 101 64 111 C40 101 23 83 23 60 V29.5 Z" fill="none" stroke="#d6b56c" stroke-opacity="0.38" stroke-width="1.4"/>
  <path d="M35 36 H93 M35 91 H93" stroke="#d6b56c" stroke-opacity="0.28" stroke-width="1.2"/>
  <polygon points="${starPath(64, 37, 13, 5.4)}" fill="url(#gold)"/>
  <text x="64" y="83" text-anchor="middle" font-family="Bahnschrift, 'Arial Narrow', Arial, sans-serif" font-size="31" font-weight="700" letter-spacing="1.5" fill="#f0cf86">MP</text>
  <path d="M48 99 L56 103 L64 97 L72 103 L80 99" fill="none" stroke="#d6b56c" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;
}

function faviconSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <rect width="64" height="64" rx="13" fill="#0d120f"/>
  <path d="M32 5 L55 13 V32 C55 45 45 55 32 60 C19 55 9 45 9 32 V13 Z" fill="#18211a" stroke="#d6b56c" stroke-width="3" stroke-linejoin="round"/>
  <polygon points="${starPath(32, 21, 6.5, 2.7)}" fill="#f0cf86"/>
  <text x="32" y="46" text-anchor="middle" font-family="Bahnschrift, 'Arial Narrow', Arial, sans-serif" font-size="19" font-weight="700" fill="#f0cf86">MP</text>
</svg>
`;
}

function variantArt(variant, accent) {
  if (variant === 'radar') {
    return `<g fill="none" stroke="${accent}" transform="translate(935 345)">
      ${[110, 190, 270, 350].map((r) => `<circle r="${r}" stroke-opacity="${r === 110 ? 0.55 : 0.28}" stroke-width="${r === 110 ? 2.2 : 1.2}"/>`).join('')}
      <path d="M-380 0 H380 M0 -380 V380" stroke-opacity="0.22" stroke-width="1.2"/>
      <path d="M0 0 L245 -175 A300 300 0 0 0 290 -76 Z" fill="${accent}" fill-opacity="0.14" stroke="none"/>
      <circle r="7" fill="${accent}"/>
      <circle cx="-142" cy="86" r="5" fill="${accent}" fill-opacity="0.85" stroke="none"/>
      <circle cx="126" cy="-136" r="4.5" fill="${accent}" fill-opacity="0.65" stroke="none"/>
      <path d="M-26 0 H26 M0 -26 V26" stroke-opacity="0.9" stroke-width="2.4"/>
      <path d="M-190 190 L-120 120 M190 -190 L120 -120" stroke-opacity="0.5" stroke-width="2"/>
    </g>`;
  }
  if (variant === 'bars') {
    const bars = [70, 130, 100, 190, 150, 250, 210, 310];
    return `<g transform="translate(770 110)">
      <path d="M0 520 H390" stroke="${accent}" stroke-opacity="0.35" stroke-width="1.5"/>
      ${bars.map((h, i) => `<rect x="${i * 46}" y="${520 - h}" width="26" height="${h}" fill="${accent}" fill-opacity="${0.18 + i * 0.08}" stroke="${accent}" stroke-opacity="0.55"/>`).join('')}
      <path d="M10 425 L70 388 L116 410 L162 310 L208 340 L254 250 L300 280 L350 176" fill="none" stroke="#f0eee6" stroke-opacity="0.72" stroke-width="2.6"/>
      ${[[70, 388], [162, 310], [254, 250], [350, 176]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="6" fill="#0d120f" stroke="#f0eee6" stroke-width="2.4"/>`).join('')}
      <text x="0" y="50" font-family="Bahnschrift, Arial, sans-serif" font-size="20" letter-spacing="4" fill="${accent}" fill-opacity="0.75">STATISTICS / WEEK 51</text>
    </g>`;
  }
  if (variant === 'chevrons') {
    return `<g transform="translate(760 120)" fill="none" stroke="${accent}" stroke-linejoin="miter">
      ${[0, 1, 2, 3].map((i) => `<path d="M${i * 96} 40 L${i * 96 + 92} 240 L${i * 96} 440" stroke-width="${18 - i * 2}" stroke-opacity="${0.9 - i * 0.18}"/>`).join('')}
      <path d="M18 520 H510" stroke-opacity="0.35" stroke-width="1.5"/>
      <text x="18" y="568" font-family="Bahnschrift, Arial, sans-serif" font-size="20" letter-spacing="4" fill="${accent}" fill-opacity="0.8">ACADEMY / RECRUITMENT OPEN</text>
    </g>`;
  }
  if (variant === 'map') {
    return `<g transform="translate(740 95)" fill="none" stroke="${accent}">
      <path d="M40 180 C90 80 190 70 250 130 C310 190 270 260 350 300 C410 330 430 410 380 470" stroke-opacity="0.42" stroke-width="2"/>
      <path d="M10 265 C80 210 140 250 210 220 C280 190 330 230 390 180" stroke-opacity="0.28" stroke-width="1.4"/>
      <path d="M80 420 C150 360 220 400 290 350 C350 308 390 360 460 330" stroke-opacity="0.28" stroke-width="1.4"/>
      <path d="M50 62 L450 445" stroke="#f0eee6" stroke-opacity="0.6" stroke-width="2.4" stroke-dasharray="12 10"/>
      ${[[50, 62], [450, 445]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="18" stroke-opacity="0.6" stroke-width="2"/><circle cx="${x}" cy="${y}" r="6" fill="${accent}" stroke="none"/>`).join('')}
      <path d="M330 128 h78 v78 h-78 Z M342 140 h54 v54 h-54 Z" stroke-opacity="0.8" stroke-width="2"/>
      <path d="M369 128 V206 M330 167 H408" stroke-opacity="0.8" stroke-width="2"/>
      <text x="12" y="560" font-family="Bahnschrift, Arial, sans-serif" font-size="20" letter-spacing="4" fill="${accent}" fill-opacity="0.8">SECTOR 7 / JOINT RAID</text>
    </g>`;
  }
  if (variant === 'shield') {
    return `<g transform="translate(790 105)" fill="none" stroke="${accent}">
      <path d="M180 0 L350 58 V214 C350 340 270 430 180 470 C90 430 10 340 10 214 V58 Z" stroke-opacity="0.65" stroke-width="3"/>
      <path d="M180 42 L312 86 V214 C312 315 250 388 180 424 C110 388 48 315 48 214 V86 Z" stroke-opacity="0.3" stroke-width="1.5"/>
      <polygon points="${starPath(180, 170, 44, 18)}" fill="${accent}" fill-opacity="0.7" stroke="none"/>
      <path d="M100 285 L142 320 L180 276 L218 320 L260 285" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0.8"/>
      <text x="180" y="566" text-anchor="middle" font-family="Bahnschrift, Arial, sans-serif" font-size="20" letter-spacing="4" fill="${accent}" fill-opacity="0.8">CONVOY ESCORT / 24-7</text>
    </g>`;
  }
  // 'paw' / k9 variant
  return `<g transform="translate(790 120)" fill="none" stroke="${accent}">
    <circle cx="180" cy="250" r="150" stroke-opacity="0.35" stroke-width="2"/>
    <circle cx="180" cy="250" r="96" stroke-opacity="0.55" stroke-width="1.6" stroke-dasharray="8 10"/>
    <path d="M180 96 V404 M26 250 H334" stroke-opacity="0.28" stroke-width="1.4"/>
    ${[[180, 152, 26], [120, 185, 20], [240, 185, 20], [76, 246, 18], [284, 246, 18]].map(([x, y, r]) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * 1.25}" fill="${accent}" fill-opacity="0.16" stroke-opacity="0.75" stroke-width="2.4"/>`).join('')}
    <path d="M112 300 C110 246 150 214 180 214 C210 214 250 246 248 300 C246 344 220 364 196 352 C188 348 172 348 164 352 C140 364 114 344 112 300 Z" fill="${accent}" fill-opacity="0.16" stroke-opacity="0.8" stroke-width="2.4"/>
    <text x="180" y="566" text-anchor="middle" font-family="Bahnschrift, Arial, sans-serif" font-size="20" letter-spacing="4" fill="${accent}" fill-opacity="0.8">K-9 UNIT / SEARCH &amp; SECURITY</text>
  </g>`;
}

function posterSvg({ tag, lines, accent, variant, watermark }) {
  const longest = Math.max(...lines.map((line) => line.length));
  const fontSize = longest <= 10 ? 116 : longest <= 14 ? 96 : longest <= 18 ? 78 : 62;
  const lineHeight = fontSize * 0.98;
  const firstY = 628 - (lines.length - 1) * lineHeight;
  const titleMarkup = lines
    .map(
      (line, index) =>
        `<text x="70" y="${(firstY + index * lineHeight).toFixed(1)}" font-family="Bahnschrift, 'Arial Narrow', Arial, sans-serif" font-size="${fontSize}" font-weight="700" letter-spacing="-1" fill="#f0eee6">${line}</text>`,
    )
    .join('\n    ');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 750" width="1200" height="750" role="img" aria-label="${tag}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0b100d"/>
      <stop offset="0.55" stop-color="#141c16"/>
      <stop offset="1" stop-color="#1c251c"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.78" cy="0.42" r="0.62">
      <stop offset="0" stop-color="${accent}" stop-opacity="0.24"/>
      <stop offset="0.55" stop-color="${accent}" stop-opacity="0.05"/>
      <stop offset="1" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
    <pattern id="grid" width="60" height="60" patternUnits="userSpaceOnUse">
      <path d="M60 0 H0 V60" fill="none" stroke="#dfe8db" stroke-opacity="0.055" stroke-width="1"/>
    </pattern>
    <pattern id="stripes" width="26" height="26" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="12" height="26" fill="${accent}" fill-opacity="0.16"/>
    </pattern>
    <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#080b09" stop-opacity="0"/>
      <stop offset="1" stop-color="#080b09" stop-opacity="0.82"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="750" fill="url(#bg)"/>
  <rect width="1200" height="750" fill="url(#grid)"/>
  <rect width="1200" height="750" fill="url(#glow)"/>
  <text x="1170" y="600" text-anchor="end" font-family="Bahnschrift, 'Arial Narrow', Arial, sans-serif" font-size="440" font-weight="700" fill="#f0eee6" fill-opacity="0.035">${watermark}</text>
  ${variantArt(variant, accent)}
  <rect x="0" y="640" width="1200" height="110" fill="url(#fade)"/>
  <rect x="70" y="58" width="54" height="5" fill="${accent}"/>
  <text x="70" y="102" font-family="Bahnschrift, 'Arial Narrow', Arial, sans-serif" font-size="22" font-weight="600" letter-spacing="4.5" fill="${accent}">${tag}</text>
  <g>
    ${titleMarkup}
  </g>
  <path d="M70 704 H1130" stroke="#f0eee6" stroke-opacity="0.18"/>
  <text x="70" y="728" font-family="Bahnschrift, 'Arial Narrow', Arial, sans-serif" font-size="16" letter-spacing="3.2" fill="#c8cec4" fill-opacity="0.72">AMAZINH RP // ВОЕННАЯ ПОЛИЦИЯ // ДОНБАСС ПОРОЖНЯК НЕ ГОНИ</text>
  <path d="M1096 22 H1178 V104 M1096 22 H1128 M1178 104 H1146" fill="none" stroke="#f0eee6" stroke-opacity="0.35" stroke-width="2"/>
  <rect x="0" y="726" width="1200" height="24" fill="url(#stripes)"/>
</svg>
`;
}

const assets = [
  ['emblem.svg', emblemSvg(128)],
  ['favicon.svg', faviconSvg()],
  [
    'news-1.svg',
    posterSvg({
      tag: 'ПРИКАЗ №14 // ПАТРУЛИРОВАНИЕ',
      lines: ['НОВЫЙ', 'ПОРЯДОК', 'ПАТРУЛЯ'],
      accent: '#d6b56c',
      variant: 'radar',
      watermark: '14',
    }),
  ],
  [
    'news-2.svg',
    posterSvg({
      tag: 'СВОДКА НЕДЕЛИ // СТАТИСТИКА',
      lines: ['37', 'ЗАДЕРЖАНИЙ'],
      accent: '#8da4b5',
      variant: 'bars',
      watermark: '37',
    }),
  ],
  [
    'news-3.svg',
    posterSvg({
      tag: 'НАБОР В АКАДЕМИЮ // OPEN',
      lines: ['СТАНЬ', 'В СТРОЙ'],
      accent: '#9fb38b',
      variant: 'chevrons',
      watermark: 'MP',
    }),
  ],
  [
    'news-4.svg',
    posterSvg({
      tag: 'ОПЕРАЦИЯ «ЗАСЛОН» // РЕЙД',
      lines: ['ЗАСЛОН', 'ИТОГИ'],
      accent: '#c98d63',
      variant: 'map',
      watermark: '04',
    }),
  ],
  [
    'gallery-1.svg',
    posterSvg({
      tag: 'ХРОНИКА СЛУЖБЫ // 01',
      lines: ['НОЧНОЙ', 'ПАТРУЛЬ'],
      accent: '#8da4b5',
      variant: 'radar',
      watermark: '01',
    }),
  ],
  [
    'gallery-2.svg',
    posterSvg({
      tag: 'ХРОНИКА СЛУЖБЫ // 02',
      lines: ['ПОСТРОЕНИЕ', 'ПЕРЕД СМЕНОЙ'],
      accent: '#d6b56c',
      variant: 'shield',
      watermark: '02',
    }),
  ],
  [
    'gallery-3.svg',
    posterSvg({
      tag: 'ХРОНИКА СЛУЖБЫ // 03',
      lines: ['УЧЕНИЯ', 'АКАДЕМИИ'],
      accent: '#9fb38b',
      variant: 'chevrons',
      watermark: '03',
    }),
  ],
  [
    'gallery-4.svg',
    posterSvg({
      tag: 'ХРОНИКА СЛУЖБЫ // 04',
      lines: ['ОПЕРАЦИЯ', '«ЗАСЛОН»'],
      accent: '#c98d63',
      variant: 'map',
      watermark: '04',
    }),
  ],
  [
    'gallery-5.svg',
    posterSvg({
      tag: 'ХРОНИКА СЛУЖБЫ // 05',
      lines: ['ОХРАНА', 'КОНВОЯ'],
      accent: '#b9a37a',
      variant: 'shield',
      watermark: '05',
    }),
  ],
  [
    'gallery-6.svg',
    posterSvg({
      tag: 'ХРОНИКА СЛУЖБЫ // 06',
      lines: ['РАБОТА', 'КИНОЛОГОВ'],
      accent: '#a9b68f',
      variant: 'paw',
      watermark: '06',
    }),
  ],
];

for (const [filename, content] of assets) {
  fs.writeFileSync(path.join(assetsDir, filename), content, 'utf8');
}
console.log(`Сгенерировано ассетов: ${assets.length} → ${assetsDir}`);
