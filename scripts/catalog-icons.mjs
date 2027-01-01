// ストア独自の用途アイコン。node scripts/catalog-icons.mjs でローカルのPNGを再生成する。
import sharp from "sharp";

const icons = {
  "mini-qr": ["155e75", "082843", `
    <path d="M15 15h11v11H15zM38 15h11v11H38zM15 38h11v11H15z"/>
    <path stroke="#5ff8db" d="M38 38h4v4h7m-11 7h1m10 0h.1"/>`],
  livecodes: ["535be5", "421d99", `
    <path d="m21 21-11 11 11 11m22-22 11 11-11 11"/>
    <path stroke="#a7f3ff" d="M37 14 27 50"/>`],
  webstatus: ["2785ef", "0b3994", `
    <rect x="11" y="14" width="42" height="36" rx="6" stroke-width="4"/>
    <path stroke-width="4" d="M12 23h40"/>
    <path stroke="#acfce6" d="m23 36 6 6 12-11"/>`],
  pomofocus: ["ff7651", "bf2045", `
    <circle cx="32" cy="35" r="18"/>
    <path d="M27 10h10m9 11 3-3"/>
    <path stroke="#ffdf88" d="M32 25v10l7 4"/>`],
  stackedit: ["16988e", "054760", `
    <path d="M19 12h26v40H19z" fill="white"/>
    <path stroke="#107670" stroke-width="4" d="M24 22h16M24 30h16M24 38h7"/>
    <path stroke="#ffcf73" stroke-width="6" d="m36 46 15-15"/>`],
  regex101: ["c74ca4", "702070", `
    <circle cx="28" cy="28" r="16"/>
    <path d="m40 40 12 12"/>
    <path stroke="#ffe19d" stroke-width="3.5" d="M28 21v14m-6-10 12 6m0-6-12 6"/>`],
  osm: ["28ac78", "066464", `
    <path stroke="#acffe4" stroke-width="4" d="m12 45 12 6 16-6 12 5"/>
    <path d="M32 40Q19 27 19 21a13 13 0 1 1 26 0Q45 27 32 40" stroke-width="3" fill="white"/>
    <circle cx="32" cy="21" r="6" fill="#0a8264" stroke="none"/>`],
  lichess: ["91654b", "3a2335", `
    <path d="M16 14h6v7h7v-7h6v7h7v-7h6v14l-6 5 2 11H20l2-11-6-5Z" stroke-width="2" fill="#fff9ef"/>
    <path stroke="#ffc676" d="M17 51h30"/>`],
};

for (const [slug, [light, dark, glyph]] of Object.entries(icons)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 64 64">
    <defs><linearGradient id="bg" x2="0.45" y2="1">
      <stop stop-color="#${light}"/><stop offset="1" stop-color="#${dark}"/>
    </linearGradient></defs>
    <rect width="64" height="64" rx="14" fill="url(#bg)"/>
    <g fill="none" stroke="white" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">${glyph}</g>
  </svg>`;
  await sharp(Buffer.from(svg)).png().toFile(`public/apps/${slug}.png`);
}
