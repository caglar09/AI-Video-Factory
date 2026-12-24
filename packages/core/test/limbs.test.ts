import { describe, expect, it } from "vitest";
import { RIG, RIG_SIDE, sanitizeSvg, unweldLimbs, weldLimbs } from "../src/index.ts";

const D = 'd="M1,1 L2,2 Z"';
/** Tasarımcının eski alışkanlığı: her parçada kendi konturu, eklemde kalın çizgi; yeni kural dolguyu konturlamaz. */
const RIGGED = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 760">
<g id="leg-l"><path ${D} fill="#222233" stroke="#000000" stroke-width="4"/><g id="shin-l"><path ${D} fill="#222233"/><path ${D} fill="#7a4a2a" stroke="#1d1a24" stroke-width="3"/></g></g>
<g id="body" fill="#336699"><path ${D}/></g>
<g id="arm-l">
  <g stroke="#000" stroke-width="4" id="sleeve"><path ${D} fill="#2e6b4f"/></g>
  <g id="empty-group"><title>x</title></g>
  <path ${D} fill="none" stroke="#111014" stroke-width="5"/>
  <path ${D} fill="none" stroke="#1f4a37" stroke-width="2.5"/>
  <line x1="1" y1="1" x2="2" y2="2" stroke="#ffffff" stroke-width="5"/>
  <polyline points="1,1 2,2" stroke="black" stroke-width="6"/>
  <path ${D} fill="#000000" opacity="0.2"/>
  <path ${D} fill="#88aa88" stroke="gold" stroke-width="2"/>
  <path ${D} style="fill:#2e6b4f;stroke:#000" stroke="#000" stroke-width="3"/>
  <g id="forearm-l"><g id="hand-l"><path ${D} fill="#e8c9a0" stroke="#1d1a24" stroke-width="3"/></g><path ${D} fill="#2e6b4f"/></g>
</g>
<g id="arm-r"><path ${D} fill="#2e6b4f"/><g id="forearm-r"><path ${D} fill="#2e6b4f"/></g></g>
<g id="leg-r"><path ${D} fill="#222233"/></g>
</svg>`;

const svg = sanitizeSvg(RIGGED);
const weld = (style: "outline" | "sketch" | "ink" = "outline") => weldLimbs(svg, style, RIG.pivots);

describe("uzuv konturu (weldLimbs)", () => {
  it("düz stilde ve svg kökü olmayan metinde çizim değişmez", () => {
    expect(weldLimbs(svg, "flat", RIG.pivots)).toBe(svg);
    expect(weldLimbs("<g/>", "outline", RIG.pivots)).toBe("<g/>");
  });

  it("her uzva parçaların altına tek kontur kopyası serer; alt parça en üstte kalır", () => {
    const out = weld();
    for (const id of ["arm-l", "forearm-l", "arm-r", "forearm-r", "leg-l", "shin-l"]) expect(out).toContain(`id="weld-${id}" fill="none" stroke="#1d1a24" stroke-width="8"`);
    // Alt parçası olmayan uzuv (leg-r) olduğu gibi kalır.
    expect(out).not.toContain('id="weld-leg-r"');
    // Alt parça üst parçanın son çocuğu olur (arm-l içinde: kopya, kalanlar, forearm-l).
    const arm = out.slice(out.indexOf('id="arm-l"'), out.indexOf('id="arm-r"'));
    expect(arm.indexOf('id="weld-arm-l"')).toBeLessThan(arm.indexOf('id="forearm-l"'));
    expect(arm.indexOf('id="forearm-l"')).toBeGreaterThan(arm.indexOf("#88aa88"));
    // El kendi konturunu bırakır ve siluete katılır: kopyası el grubunun içinde, bileğin altından başlar.
    expect(out).toContain('fill="#e8c9a0" stroke="none"');
    const hand = out.slice(out.indexOf('id="hand-l"'));
    expect(hand.indexOf('id="weld-hand-l"')).toBeLessThan(hand.indexOf('fill="#e8c9a0"'));
    expect(out).toContain('<clipPath id="weld-clip-hand-l"><path d="M-400 490H800V1200H-400Z"/></clipPath>');
    // Eli olmayan ön kolda el kopyası yok.
    expect(out).not.toContain("weld-hand-r");
    expect(sanitizeSvg(out)).toContain('clip-path="url(#weld-clip-arm-l)"');
  });

  it("parçaların kendi konturunu ve kalın eklem çizgisini atar; ince kıvrım, açık süs ve gölge kalır", () => {
    const out = weld();
    expect(out).not.toContain('stroke="#111014"');
    expect(out).not.toContain('<polyline');
    expect(out).toContain('stroke="#1f4a37"');
    expect(out).toContain('stroke="#ffffff"');
    expect(out).toContain('stroke="gold"');
    expect(out).toContain('opacity="0.2"');
    // Ana dolguyla aynı renkteki konturlu şekil konturunu kaybeder, başka renkteki (çizme) korur.
    expect(out).toContain('fill="#222233" stroke="none"');
    expect(out).toContain('fill="#7a4a2a" stroke="#1d1a24"');
  });

  it("omuz kontur kopyasını dış yan ve gövdenin dışı olarak iki kez serer; yan görünüşte kırpmaz", () => {
    const front = weld();
    expect(front).toContain('<clipPath id="weld-clip-arm-l"><path d="M-400-400H140V1200H-400Z"/><path d="M140 356L180 276H800V1200H140Z"/></clipPath>');
    expect(front).toContain('<clipPath id="weld-clip-arm-r"><path d="M800-400H260V1200H800Z"/><path d="M260 356L220 276H-400V1200H260Z"/></clipPath>');
    // Gövdenin dışı ayrı kırpmadır (Chrome evenodd çocuklu birleşik kırpmayı yanlış çiziyor).
    expect(front).toContain('<clipPath id="weld-clip-arm-l-torso"><path clip-rule="evenodd" d="M1,1 L2,2 ZM-400-400H800V1200H-400Z"/></clipPath>');
    expect(front).toContain('id="weld-arm-l-torso"');
    expect(front).toContain('<clipPath id="weld-clip-forearm-l"><path d="M-400 400H800V1200H-400Z"/></clipPath>');
    expect(sanitizeSvg(front)).toContain('clip-rule="evenodd"');
    const side = weldLimbs(svg, "outline", RIG_SIDE.pivots, true);
    expect(side).not.toContain("weld-clip-arm-l");
    expect(side).toContain("weld-clip-forearm-l");
  });

  it("gövde yolunu grupların içinde dönüşümleriyle bulur; yolu yoksa omzu düz keser", () => {
    const rig = (body: string) =>
      weldLimbs(`<svg viewBox="0 0 400 760">${body}<g id="arm-l"><path d="M0,0Z" fill="#222"/><g id="forearm-l"><path d="M0,0Z" fill="#222"/></g></g></svg>`, "outline", RIG.pivots);
    const nested = rig('<g id="body" transform="translate(1 2)"><g><rect width="5" height="5" fill="#111"/><path fill="none" d="M9,9Z"/><path fill="#111" opacity="0.1" d="M8,8Z"/><path fill="#111"/></g><g transform="scale(2)"><path transform="rotate(3)" fill="#111" d="m5,5 h9z"/></g></g>');
    expect(nested).toContain('<path clip-rule="evenodd" transform="translate(1 2) scale(2) rotate(3)" d="m5,5 h9zM-400-400H800V1200H-400Z"/>');
    for (const body of ['<g id="body"><circle r="3" fill="#111"/></g>', ""]) {
      const out = rig(body);
      expect(out).toContain('id="weld-clip-arm-l"');
      expect(out).not.toContain("weld-clip-arm-l-torso");
    }
  });

  it("stile göre kalınlık; yeniden uygulamak kopyayı çoğaltmaz ve unweld geri alır", () => {
    expect(weld("sketch")).toContain('stroke-width="6"');
    expect(weld("ink")).toContain('stroke-width="7"');
    const once = weld();
    expect(weldLimbs(once, "outline", RIG.pivots)).toBe(once);
    expect(unweldLimbs(once)).not.toContain("weld-");
    expect(unweldLimbs(svg)).toBe(svg);
  });

  it("sarmalayan grubun içindeki uzvu da bulur ve grubun boyasını miras alır", () => {
    const wrapped = weldLimbs(
      '<svg viewBox="0 0 400 760"><g fill="#2e6b4f"><g id="arm-l"><path d="M0,0Z" stroke="#000" stroke-width="4"/><g id="forearm-l"><path d="M0,0Z"/></g></g></g></svg>',
      "outline",
      RIG.pivots,
    );
    expect(wrapped).toContain('id="weld-arm-l"');
    expect(wrapped).toContain('stroke="none"');
  });

  it("uzvu olmayan iskelette kırpma tanımı eklenmez", () => {
    expect(weldLimbs('<svg viewBox="0 0 4 4"><g id="head"><path d="M0,0Z" fill="#000"/></g></svg>', "outline", RIG.pivots)).not.toContain("<defs");
  });
});
