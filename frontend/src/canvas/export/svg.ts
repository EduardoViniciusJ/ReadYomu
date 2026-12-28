import { type Clip, type Item, type Paint, type Scene, tenth } from "./scene";

// Rust only takes an SVG written exactly like this (backend/src/canvas_export.rs): a new
// element or attribute goes in its lists too. board.svg, beside the test, checks both sides.

export interface SvgParts {
  /** `@font-face` rules, from fonts.ts. */
  fonts: string;
  /** The `data:` address of each picture. Whatever is missing is not drawn. */
  pictures: Map<string, string>;
}

export const isSerif = (family: string) => /serif 4/i.test(family);

/** The same names as in fonts.ts, without a digit: another program may read them without quotes. */
const familyOf = (family: string) => (isSerif(family) ? "Reading Serif, Georgia, serif" : "Inter, Segoe UI, Helvetica, Arial, sans-serif");

export function boardSvg({ bounds, background, items }: Scene, { fonts, pictures }: SvgParts): string {
  const clips = new Map<string, string>();
  const clipped = (clip: Clip | null) => {
    if (!clip) return "";
    const shape = `<rect x="${tenth(clip.x)}" y="${tenth(clip.y)}" width="${tenth(clip.w)}" height="${tenth(clip.h)}" rx="${tenth(clip.radius)}"/>`;
    const id = clips.get(shape) ?? `c${clips.size + 1}`;
    clips.set(shape, id);
    return ` clip-path="url(#${id})"`;
  };
  const draw = (item: Item): string => {
    switch (item.kind) {
      case "box":
        return `<rect x="${tenth(item.x)}" y="${tenth(item.y)}" width="${tenth(item.w)}" height="${tenth(item.h)}" rx="${tenth(item.radius)}"${look(item)}/>`;
      case "path":
        return `<path d="${item.d}"${look(item)}/>`;
      case "text": {
        const font = ` font-size="${tenth(item.size)}" font-weight="${item.weight}" font-family="${familyOf(item.family)}"`;
        return `<text x="${tenth(item.x)}" y="${tenth(item.y)}"${font}${painted("fill", item.color)}${clipped(item.clip)} xml:space="preserve">${escape(item.text)}</text>`;
      }
      case "picture": {
        const address = pictures.get(item.id);
        return address ? `<image x="${tenth(item.x)}" y="${tenth(item.y)}" width="${tenth(item.w)}" height="${tenth(item.h)}"${clipped(item.clip)} href="${address}"/>` : "";
      }
    }
  };
  const { x, y, w, h } = bounds;
  const body = items.map(draw).filter(Boolean).join("\n");
  const cuts = [...clips].map(([shape, id]) => `<clipPath id="${id}">${shape}</clipPath>`).join("");
  const paper = `<rect x="${x}" y="${y}" width="${w}" height="${h}"${painted("fill", background)}/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}">\n<defs>${fonts && `<style>${fonts}</style>`}${cuts}</defs>\n${paper}\n${body}\n</svg>`;
}

function look({ fill, stroke, width }: { fill: Paint | null; stroke: Paint | null; width: number }): string {
  const line = stroke && width > 0 ? `${painted("stroke", stroke)} stroke-width="${tenth(width)}" stroke-linejoin="round"` : "";
  return painted("fill", fill) + line;
}

function painted(what: "fill" | "stroke", paint: Paint | null): string {
  if (!paint) return ` ${what}="none"`;
  return ` ${what}="${paint.hex}"${paint.alpha < 1 ? ` ${what}-opacity="${paint.alpha}"` : ""}`;
}

/** XML also has characters it cannot hold, written or not. */
function escape(text: string): string {
  const names: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;" };
  return text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/[&<>]/g, (char) => names[char] ?? char);
}
