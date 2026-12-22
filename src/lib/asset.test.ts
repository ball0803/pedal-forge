import { describe, expect, it } from "vitest";
import { recolorSvg, tintAssetDataUrl } from "./asset";

function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;base64,${btoa(svg)}`;
}

function decodeSvg(dataUrl: string): string {
  const body = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const binary = atob(body);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

describe("asset SVG recolouring", () => {
  it("replaces paint colours while preserving none and url paints", () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" fill="none" stroke="#0a0806"><path d="M0 0h10" style="fill:red;stroke:none"/><rect fill="url(#g)"/></svg>';
    const colored = recolorSvg(svg, "#ff0000");
    expect(colored).toContain('stroke="#ff0000"');
    expect(colored).toContain('fill="none"');
    expect(colored).toContain('style="fill:#ff0000;stroke:none"');
    expect(colored).toContain('fill="url(#g)"');
    expect(colored).not.toContain("#0a0806");
  });

  it("adds a default fill to a root without a fill attribute", () => {
    const plain = recolorSvg(
      '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h4"/></svg>',
      "#0080ff",
    );
    expect(plain).toContain('<svg xmlns="http://www.w3.org/2000/svg" fill="#0080ff">');
  });

  it("recolours embedded SVG data URLs and leaves PNG assets alone", () => {
    const url = svgDataUrl(
      '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><path d="M0 0h8" stroke="#000"/></svg>',
    );
    const colored = tintAssetDataUrl(url, [0, 1, 0]);
    expect(colored.startsWith("data:image/svg+xml;base64,")).toBe(true);
    expect(decodeSvg(colored)).toContain('stroke="#00ff00"');
    const png = "data:image/png;base64,AAAA";
    expect(tintAssetDataUrl(png, [0, 1, 0])).toBe(png);
  });
});
