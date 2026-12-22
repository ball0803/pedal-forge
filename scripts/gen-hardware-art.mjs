#!/usr/bin/env node
/**
 * Generates blueprint line art for the standard hardware models.
 *
 *   node scripts/gen-hardware-art.mjs
 *
 * The drawings are projected straight from the CAD meshes in
 * `assets/components/*.pfb` (PFB1: u32 triangle count, then per corner
 * position + normal as f32). Each model is drawn from its best reading angle:
 * knobs and the footswitch are tilted so the top face and side profile read
 * together, while the mini toggle is viewed near-horizontally so the lever is
 * shown from the side. Feature edges (creases, boundaries and view-dependent
 * silhouettes) are kept, then tested against a depth buffer so occluded lines
 * are dropped.
 *
 * Output: `src/lib/hardwareArt.ts` — 160×120 SVG path data per model.
 *
 * Keep the component table in sync with `src-tauri/src/components.rs`.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const COMPONENT_DIR = path.join(ROOT, "assets", "components");
const OUTPUT_FILE = path.join(ROOT, "src", "lib", "hardwareArt.ts");

const VIEW_WIDTH = 160;
const VIEW_HEIGHT = 120;
const PADDING = 14;
const CREASE_ANGLE = 28; // degrees — edges sharper than this are drawn
const DEPTH_SAMPLES = 0.6; // viewBox units between visibility samples
const DEPTH_BIAS = 0.85; // mm — clears self-occlusion near silhouettes

/**
 * Model registry: the same meshes and offsets as `COMPONENTS` in
 * `src-tauri/src/components.rs`, plus the viewing angle for the card art.
 * `az` is the horizontal angle around the panel normal and `el` is the
 * elevation above the panel (degrees).
 */
const MODELS = [
  {
    id: "grayhill-947705-017",
    title: "Grayhill 947705-017",
    detail: "knob",
    az: 35,
    el: 32,
    meshes: [{ file: "knob_grayhill.pfb", zOffset: 0 }],
  },
  {
    id: "nkk-mrk112-a",
    title: "NKK MRK",
    detail: "knurled knob",
    az: 35,
    el: 30,
    meshes: [{ file: "knob_mrk.pfb", zOffset: 0 }],
  },
  {
    id: "rotary-switch-knob",
    title: "Rotary switch",
    detail: "wing knob",
    az: 35,
    el: 32,
    meshes: [{ file: "knob_rotary.pfb", zOffset: 0 }],
  },
  {
    id: "mts-102-a2",
    title: "MTS-102-A2",
    detail: "mini toggle",
    az: 20,
    el: 16,
    meshes: [
      { file: "toggle_mts102a2_base.pfb", zOffset: 0 },
      // Keep the lever upright in the card so the drawing sits centred.
      { file: "toggle_mts102a2_lever.pfb", zOffset: 0 },
    ],
  },
  {
    id: "3pdt-led-footswitch",
    title: "3PDT LED",
    detail: "footswitch",
    az: 32,
    el: 32,
    meshes: [
      { file: "footswitch_led_body.pfb", zOffset: 0 },
      { file: "footswitch_led_ring.pfb", zOffset: 0 },
      { file: "footswitch_led_cap.pfb", zOffset: 0 },
      { file: "footswitch_led_captip.pfb", zOffset: 0 },
    ],
  },
  {
    id: "3pdt-footswitch",
    title: "3PDT",
    detail: "footswitch",
    az: 32,
    el: 32,
    meshes: [
      { file: "footswitch_3pdt_body.pfb", zOffset: 0 },
      { file: "footswitch_3pdt_plunger.pfb", zOffset: 0 },
      { file: "footswitch_3pdt_cap.pfb", zOffset: 0 },
      { file: "footswitch_3pdt_captip.pfb", zOffset: 0 },
    ],
  },
  {
    id: "3pdt-nut-footswitch",
    title: "3PDT hex nut",
    detail: "footswitch",
    az: 32,
    el: 32,
    meshes: [
      { file: "footswitch_3pdt_nut_body.pfb", zOffset: 0 },
      { file: "footswitch_3pdt_nut_cap.pfb", zOffset: 0 },
      { file: "footswitch_3pdt_nut_captip.pfb", zOffset: 0 },
    ],
  },
  {
    id: "momentary-footswitch",
    title: "Momentary",
    detail: "footswitch cover",
    az: 32,
    el: 32,
    meshes: [
      { file: "footswitch_cover_bottom.pfb", zOffset: 0 },
      { file: "footswitch_cover_cover.pfb", zOffset: 0 },
      { file: "footswitch_cover_head.pfb", zOffset: 0 },
    ],
  },
  {
    id: "led-bezel-round-5mm",
    title: "Round 5 mm",
    detail: "LED housing",
    az: 35,
    el: 34,
    meshes: [
      { file: "led_bezel_round_5mm_body.pfb", zOffset: 0 },
      { file: "led_bezel_round_5mm_lens.pfb", zOffset: 0 },
    ],
  },
  {
    id: "led-bezel-round-3mm",
    title: "Round 3 mm",
    detail: "LED housing",
    az: 35,
    el: 34,
    meshes: [
      { file: "led_bezel_round_3mm_body.pfb", zOffset: 0 },
      { file: "led_bezel_round_3mm_lens.pfb", zOffset: 0 },
    ],
  },
  {
    id: "led-bezel-domed-5mm",
    title: "Domed 5 mm",
    detail: "LED housing",
    az: 35,
    el: 34,
    meshes: [
      { file: "led_bezel_domed_5mm_body.pfb", zOffset: 0 },
      { file: "led_bezel_domed_5mm_lens.pfb", zOffset: 0 },
    ],
  },
  {
    id: "led-bezel-square-5mm",
    title: "Square 5 mm",
    detail: "LED housing",
    az: 35,
    el: 34,
    meshes: [
      { file: "led_bezel_square_5mm_body.pfb", zOffset: 0 },
      { file: "led_bezel_square_5mm_lens.pfb", zOffset: 0 },
    ],
  },
  {
    id: "led-bezel-square-3mm",
    title: "Square 3 mm",
    detail: "LED housing",
    az: 35,
    el: 34,
    meshes: [
      { file: "led_bezel_square_3mm_body.pfb", zOffset: 0 },
      { file: "led_bezel_square_3mm_lens.pfb", zOffset: 0 },
    ],
  },
  {
    id: "led-holder-plastic-5mm",
    title: "Raised 5 mm",
    detail: "LED holder",
    az: 35,
    el: 34,
    meshes: [
      { file: "led_holder_plastic_5mm_body.pfb", zOffset: 0 },
      { file: "led_holder_plastic_5mm_lens.pfb", zOffset: 0 },
    ],
  },
  {
    id: "led-bezel-hex-5mm",
    title: "Hex 5 mm",
    detail: "LED housing",
    az: 35,
    el: 34,
    meshes: [
      { file: "led_bezel_hex_5mm_body.pfb", zOffset: 0 },
      { file: "led_bezel_hex_5mm_lens.pfb", zOffset: 0 },
    ],
  },
  {
    id: "slidepot-60mm-alps",
    title: "ALPS fader",
    detail: "60 mm slide pot",
    az: 38,
    el: 30,
    meshes: [
      { file: "slidepot_60mm_body.pfb", zOffset: 0 },
      { file: "slidepot_60mm_lever.pfb", zOffset: 0 },
      { file: "fader_cap_alps.pfb", zOffset: 0 },
    ],
  },
  {
    id: "slidepot-60mm-akai",
    title: "APC40 fader",
    detail: "60 mm slide pot",
    az: 38,
    el: 30,
    meshes: [
      { file: "slidepot_60mm_body.pfb", zOffset: 0 },
      { file: "slidepot_60mm_lever.pfb", zOffset: 0 },
      { file: "fader_cap_akai.pfb", zOffset: 0 },
    ],
  },
  {
    id: "slidepot-60mm-grove",
    title: "Grove fader",
    detail: "60 mm slide pot",
    az: 38,
    el: 30,
    meshes: [
      { file: "slidepot_60mm_body.pfb", zOffset: 0 },
      { file: "slidepot_60mm_lever.pfb", zOffset: 0 },
      { file: "fader_cap_grove.pfb", zOffset: 0 },
    ],
  },
  {
    id: "slidepot-60mm-bouton",
    title: "Bouton fader",
    detail: "60 mm slide pot",
    az: 38,
    el: 30,
    meshes: [
      { file: "slidepot_60mm_body.pfb", zOffset: 0 },
      { file: "slidepot_60mm_lever.pfb", zOffset: 0 },
      { file: "fader_cap_bouton.pfb", zOffset: 0 },
    ],
  },
];

/* ---- tiny vector helpers -------------------------------------------------- */

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/* ---- mesh loading --------------------------------------------------------- */

function readMesh(file) {
  const data = fs.readFileSync(path.join(COMPONENT_DIR, file));
  if (data.toString("ascii", 0, 4) !== "PFB1") {
    throw new Error(`bad pfb header in ${file}`);
  }
  const triangles = data.readUInt32LE(4);
  const tris = [];
  const float = (offset) => data.readFloatLE(offset);
  for (let t = 0; t < triangles; t += 1) {
    const points = [];
    for (let corner = 0; corner < 3; corner += 1) {
      // Per corner: 3 f32 position + 3 f32 normal. Normals are re-derived
      // from the triangle winding, which is all the edge test needs.
      const offset = 8 + (t * 3 + corner) * 24;
      points.push([float(offset), float(offset + 4), float(offset + 8)]);
    }
    tris.push(points);
  }
  return tris;
}

/** Canonical local mesh space: X right, Y up-screen (top view), Z out of panel. */
function placeMeshVertex(mesh, point) {
  let [x, y, z] = point;
  if (mesh.tilt) {
    const sin = Math.sin(mesh.tilt);
    const cos = Math.cos(mesh.tilt);
    const nx = cos * x + sin * z;
    const nz = -sin * x + cos * z;
    x = nx + mesh.pivot[0];
    z = nz + mesh.pivot[2];
  }
  z += mesh.zOffset ?? 0;
  return [x, y, z];
}

function collectTriangles(model) {
  const tris = [];
  for (const mesh of model.meshes) {
    for (const points of readMesh(mesh.file)) {
      const placed = points.map((point) => placeMeshVertex(mesh, point));
      const normal = cross(sub(placed[1], placed[0]), sub(placed[2], placed[0]));
      const length = Math.hypot(normal[0], normal[1], normal[2]);
      if (length < 1e-9) {
        continue;
      }
      tris.push({
        points: placed,
        normal: normal.map((value) => value / length),
      });
    }
  }
  return tris;
}

/* ---- blueprint projection ------------------------------------------------- */

function buildArt(model) {
  const tris = collectTriangles(model);

  // Orthographic camera looking at the origin from the chosen angle.
  const az = (model.az * Math.PI) / 180;
  const el = (model.el * Math.PI) / 180;
  const towardCamera = [
    Math.cos(el) * Math.cos(az),
    Math.cos(el) * Math.sin(az),
    Math.sin(el),
  ];
  const screenRight = [-Math.sin(az), Math.cos(az), 0];
  const screenUp = [
    -Math.sin(el) * Math.cos(az),
    -Math.sin(el) * Math.sin(az),
    Math.cos(el),
  ];
  // [screen x, screen y (down), depth toward the camera]
  const project = (point) => [
    dot(point, screenRight),
    -dot(point, screenUp),
    dot(point, towardCamera),
  ];

  // Weld vertices and find feature edges.
  const vertexKey = (point) => point.map((value) => Math.round(value * 1000)).join(",");
  const edges = new Map();
  for (const tri of tris) {
    for (let k = 0; k < 3; k += 1) {
      const a = vertexKey(tri.points[k]);
      const b = vertexKey(tri.points[(k + 1) % 3]);
      if (a === b) {
        continue;
      }
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      let edge = edges.get(key);
      if (!edge) {
        edge = { a: tri.points[k], b: tri.points[(k + 1) % 3], faces: [] };
        edges.set(key, edge);
      }
      edge.faces.push(tri.normal);
    }
  }

  const creaseCos = Math.cos((CREASE_ANGLE * Math.PI) / 180);
  const candidates = [];
  for (const edge of edges.values()) {
    let draw = edge.faces.length === 1; // open boundary
    if (!draw) {
      let minFacing = 1;
      let maxFacing = -1;
      let sharp = false;
      for (let i = 0; i < edge.faces.length; i += 1) {
        const facing = dot(edge.faces[i], towardCamera);
        minFacing = Math.min(minFacing, facing);
        maxFacing = Math.max(maxFacing, facing);
        for (let j = i + 1; j < edge.faces.length; j += 1) {
          if (dot(edge.faces[i], edge.faces[j]) < creaseCos) {
            sharp = true;
          }
        }
      }
      draw = sharp || (minFacing < 0 && maxFacing > 0); // crease or silhouette
    }
    if (draw) {
      candidates.push(edge);
    }
  }

  // Fit the projection into the card's 160×120 viewBox.
  const projected = tris.map((tri) => tri.points.map(project));
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const tri of projected) {
    for (const point of tri) {
      minX = Math.min(minX, point[0]);
      maxX = Math.max(maxX, point[0]);
      minY = Math.min(minY, point[1]);
      maxY = Math.max(maxY, point[1]);
    }
  }
  const scale = Math.min(
    (VIEW_WIDTH - 2 * PADDING) / (maxX - minX),
    (VIEW_HEIGHT - 2 * PADDING) / (maxY - minY),
  );
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  const toView = (point) => [
    VIEW_WIDTH / 2 + (point[0] - centerX) * scale,
    VIEW_HEIGHT / 2 + (point[1] - centerY) * scale,
  ];

  // Depth buffer at 2 samples per viewBox unit, keeping the closest surface.
  const RESOLUTION = 2;
  const bufferWidth = VIEW_WIDTH * RESOLUTION;
  const bufferHeight = VIEW_HEIGHT * RESOLUTION;
  const depth = new Float32Array(bufferWidth * bufferHeight).fill(-Infinity);
  for (const tri of projected) {
    const v = tri.map((point) => {
      const view = toView(point);
      return [view[0] * RESOLUTION, view[1] * RESOLUTION, point[2]];
    });
    const area =
      (v[1][0] - v[0][0]) * (v[2][1] - v[0][1]) -
      (v[2][0] - v[0][0]) * (v[1][1] - v[0][1]);
    if (Math.abs(area) < 1e-9) {
      continue;
    }
    const x0 = Math.max(0, Math.floor(Math.min(v[0][0], v[1][0], v[2][0])));
    const x1 = Math.min(bufferWidth - 1, Math.ceil(Math.max(v[0][0], v[1][0], v[2][0])));
    const y0 = Math.max(0, Math.floor(Math.min(v[0][1], v[1][1], v[2][1])));
    const y1 = Math.min(bufferHeight - 1, Math.ceil(Math.max(v[0][1], v[1][1], v[2][1])));
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const px = x + 0.5;
        const py = y + 0.5;
        const w0 =
          ((v[1][0] - px) * (v[2][1] - py) - (v[2][0] - px) * (v[1][1] - py)) / area;
        const w1 =
          ((v[2][0] - px) * (v[0][1] - py) - (v[0][0] - px) * (v[2][1] - py)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) {
          continue;
        }
        const z = w0 * v[0][2] + w1 * v[1][2] + w2 * v[2][2];
        const index = y * bufferWidth + x;
        if (z > depth[index]) {
          depth[index] = z;
        }
      }
    }
  }
  const depthAt = (x, y) => {
    const ix = Math.max(
      0,
      Math.min(bufferWidth - 1, Math.round(x * RESOLUTION - 0.5)),
    );
    const iy = Math.max(
      0,
      Math.min(bufferHeight - 1, Math.round(y * RESOLUTION - 0.5)),
    );
    return depth[iy * bufferWidth + ix];
  };

  // Sample each edge along its length and keep visible runs only.
  const visibleSegments = [];
  for (const edge of candidates) {
    const qa = project(edge.a);
    const qb = project(edge.b);
    const a = toView(qa);
    const b = toView(qb);
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy);
    if (length < 0.35) {
      continue;
    }
    const steps = Math.max(1, Math.ceil(length / DEPTH_SAMPLES));
    let start = -1;
    const flush = (end) => {
      if (start < 0) {
        return;
      }
      visibleSegments.push([
        [a[0] + (dx * start) / steps, a[1] + (dy * start) / steps],
        [a[0] + (dx * end) / steps, a[1] + (dy * end) / steps],
      ]);
      start = -1;
    };
    for (let i = 0; i < steps; i += 1) {
      const t = (i + 0.5) / steps;
      const x = a[0] + dx * t;
      const y = a[1] + dy * t;
      const z = qa[2] + (qb[2] - qa[2]) * t;
      // Probe the neighbourhood so the silhouette's own front face does not
      // immediately occlude the line sitting on its edge.
      const nearest = Math.max(
        depthAt(x, y),
        depthAt(x + 0.4, y),
        depthAt(x - 0.4, y),
        depthAt(x, y + 0.4),
        depthAt(x, y - 0.4),
      );
      const visible = z + DEPTH_BIAS >= nearest;
      if (visible && start < 0) {
        start = i;
      } else if (!visible) {
        flush(i);
      }
    }
    flush(steps);
  }

  const pathData = visibleSegments
    .map(
      ([from, to]) =>
        `M${from[0].toFixed(1)} ${from[1].toFixed(1)}L${to[0].toFixed(1)} ${to[1].toFixed(1)}`,
    )
    .join("");

  return { ...model, path: pathData, segments: visibleSegments.length };
}

/* ---- output --------------------------------------------------------------- */

const results = MODELS.map(buildArt);
const entries = results
  .map(
    (art) =>
      `  ${JSON.stringify(art.id)}: {\n` +
      `    title: ${JSON.stringify(art.title)},\n` +
      `    detail: ${JSON.stringify(art.detail)},\n` +
      `    path: ${JSON.stringify(art.path)},\n` +
      `  },`,
  )
  .join("\n");

const source = `/**
 * Blueprint line art for the standard hardware models.
 *
 * GENERATED by \`scripts/gen-hardware-art.mjs\` from the CAD meshes in
 * \`assets/components/\`. Do not edit by hand — run \`pnpm art\`.
 *
 * Each path is drawn in a ${VIEW_WIDTH}×${VIEW_HEIGHT} viewBox using visible feature and
 * silhouette edges only, from the model's best reading angle.
 */

export const HARDWARE_ART_VIEWBOX = "0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}";

export interface HardwareArt {
  /** Model name shown under the drawing. */
  title: string;
  /** Secondary caption under the model name. */
  detail: string;
  /** SVG path data for the blueprint strokes. */
  path: string;
}

export const HARDWARE_ART: Readonly<Record<string, HardwareArt>> = {
${entries}
};
`;

fs.writeFileSync(OUTPUT_FILE, source);
for (const art of results) {
  console.log(
    `${art.id}: ${art.segments} line segments, ${(art.path.length / 1024).toFixed(1)} kB`,
  );
}
console.log(`wrote ${path.relative(ROOT, OUTPUT_FILE)}`);
