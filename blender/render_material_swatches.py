"""Pedal Forge — Cycles renders for the inspector material swatch cards.

Usage:
  blender --background --factory-startup --python blender/render_material_swatches.py

Renders one photoreal 4:3 material ball per surface into `public/` using the
same studio lighting recipe as `bake_pedal.py`:
  - `public/materials/<slug>.webp` — enclosure finishes (powder coat, brushed
    aluminium, raw dark steel, cream, gloss enamel, textured rubber).
  - `public/finishes/<slug>.webp` — hardware finishes (brass, nickel, black
    oxide).
  - `public/presets/<id>.webp` — colour presets from `src/lib/materials.ts`.

The enclosure material and colour preset swatches are representative colours
only; the colour picker still controls the painted surfaces.
"""
import argparse
import math
import os
import sys

import bpy
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_OUT = os.path.join(ROOT, "public")
DEFAULT_HDRI = os.path.join(ROOT, "assets", "env", "studio_small_08_1k.hdr")

# Material name -> representative sRGB colour + output slug.
SWATCHES = [
    # Powder coat: a classic slate-blue painted enclosure.
    ("Powder", "powder", (0.20, 0.31, 0.40)),
    # Brushed aluminium: cool silver.
    ("Brushed", "brushed", (0.72, 0.74, 0.76)),
    # Raw dark steel: neutral dark grey.
    ("DarkSteel", "dark-steel", (0.27, 0.275, 0.285)),
    # Cream / ivory: matches the Cream material reset colour (0xc8bca8).
    ("Cream", "cream", (0.784, 0.737, 0.659)),
    # Gloss enamel: signature pedal teal.
    ("Gloss", "gloss", (0.208, 0.376, 0.365)),
    # Textured rubber / tolex: near-black.
    ("Rubber", "rubber", (0.045, 0.048, 0.055)),
]

# Hardware finishes: slug -> sRGB colour (matches `hardware_mat` in bake_pedal.py).
FINISHES = [
    ("Brass", "brass", (0.82, 0.64, 0.34)),
    ("Nickel", "nickel", (0.86, 0.87, 0.88)),
    ("BlackOxide", "black-oxide", (0.09, 0.09, 0.10)),
]

# Colour presets: keep in sync with `MATERIAL_PRESETS` in `src/lib/materials.ts`.
# id, sRGB colour, metallic, roughness
PRESETS = [
    ("gold", (0.95, 0.78, 0.33), 1.0, 0.15),
    ("brass", (0.789, 0.655, 0.416), 1.0, 0.22),
    ("nickel", (0.85, 0.87, 0.88), 1.0, 0.12),
    ("chrome", (0.95, 0.96, 0.97), 1.0, 0.05),
    ("copper", (0.85, 0.48, 0.28), 1.0, 0.2),
    ("satin-aluminium", (0.72, 0.74, 0.76), 0.85, 0.35),
    ("black-oxide", (0.08, 0.083, 0.09), 0.85, 0.36),
    ("black-plastic", (0.06, 0.065, 0.075), 0.0, 0.4),
    ("ivory-paint", (0.85, 0.82, 0.74), 0.0, 0.42),
    ("enamel-teal", (0.208, 0.376, 0.365), 0.0, 0.35),
    ("anodized-red", (0.62, 0.16, 0.12), 0.7, 0.28),
]


def parse_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default=DEFAULT_OUT)
    parser.add_argument("--hdri", default=DEFAULT_HDRI)
    parser.add_argument("--size", type=int, default=640)
    parser.add_argument("--samples", type=int, default=128)
    return parser.parse_args(argv)


def srgb_to_linear(c):
    def ch(v):
        v = max(0.0, min(1.0, v))
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4

    return (ch(c[0]), ch(c[1]), ch(c[2]))


def set_in(node, names, value):
    for name in names:
        if name in node.inputs:
            try:
                node.inputs[name].default_value = value
                return True
            except Exception:
                pass
    return False


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)


# ----------------------------------------------------------------------------- studio scene


def setup_world(scene, hdri_path):
    world = bpy.data.worlds.new("swatch_world")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg_env = nt.nodes.new("ShaderNodeBackground")
    bg_cam = nt.nodes.new("ShaderNodeBackground")
    lp = nt.nodes.new("ShaderNodeLightPath")
    mix = nt.nodes.new("ShaderNodeMixShader")
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    try:
        env.image = bpy.data.images.load(hdri_path)
    except Exception as exc:  # pragma: no cover - environment error
        print("HDRI load failed:", exc, flush=True)
    bg_env.inputs["Strength"].default_value = 0.9
    nt.links.new(env.outputs["Color"], bg_env.inputs["Color"])
    bg_cam.inputs["Color"].default_value = (0.010, 0.012, 0.016, 1.0)
    bg_cam.inputs["Strength"].default_value = 1.0
    nt.links.new(lp.outputs["Is Camera Ray"], mix.inputs["Fac"])
    nt.links.new(bg_env.outputs["Background"], mix.inputs[1])
    nt.links.new(bg_cam.outputs["Background"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])


def cyclorama(profile, half_width=1.6):
    """Extrudes a 2D (y, z) studio profile into a seamless curved backdrop."""
    verts = []
    faces = []
    xs = (-half_width, half_width)
    for x in xs:
        for y, z in profile:
            verts.append((x, y, z))
    n = len(profile)
    for j in range(n - 1):
        faces.append((j, j + 1, n + j + 1, n + j))
    mesh = bpy.data.meshes.new("studio_backdrop")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    for poly in mesh.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new("studio_backdrop", mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def studio_backdrop_material():
    mat = bpy.data.materials.new("studio_backdrop")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    # Keep the sweep a deep studio charcoal so the cards sit on the dark UI.
    # No specular: a glossy bounce of the softboxes would wash the backdrop
    # grey, while the matte diffuse sweep still shows the soft contact shadow.
    lin = srgb_to_linear((0.030, 0.034, 0.040))
    set_in(bsdf, ["Base Color"], (lin[0], lin[1], lin[2], 1.0))
    set_in(bsdf, ["Metallic"], 0.0)
    set_in(bsdf, ["Roughness"], 0.85)
    set_in(bsdf, ["Specular IOR Level", "Specular"], 0.0)
    return mat


def add_studio_backdrop(scene):
    # Flat floor, then a quarter-circle sweep up into the back wall.
    floor_end = 0.30
    radius = 0.75
    wall_top = 1.9
    profile = [(-1.2, 0.0), (floor_end, 0.0)]
    steps = 28
    for i in range(1, steps + 1):
        angle = (math.pi * 0.5) * (i / steps)
        profile.append(
            (floor_end + radius * math.sin(angle), radius * (1.0 - math.cos(angle)))
        )
    profile.append((floor_end + radius, wall_top))
    obj = cyclorama(profile)
    obj.data.materials.append(studio_backdrop_material())
    return obj


def add_sphere(scene, radius=0.05):
    bpy.ops.mesh.primitive_uv_sphere_add(
        segments=160,
        ring_count=96,
        radius=radius,
        location=(0.0, 0.0, radius),
    )
    sphere = bpy.context.active_object
    sphere.name = "material_ball"
    bpy.ops.object.shade_smooth()
    return sphere


def add_lights(scene):
    def area(name, loc, size, power, color=(1, 1, 1)):
        data = bpy.data.lights.new(name, "AREA")
        data.shape = "RECTANGLE"
        data.size = size[0]
        data.size_y = size[1]
        data.energy = power
        data.color = color
        obj = bpy.data.objects.new(name, data)
        scene.collection.objects.link(obj)
        obj.location = loc
        direction = Vector((0.0, 0.0, 0.06)) - Vector(loc)
        obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        return obj

    area("key_softbox", (-0.65, -0.55, 0.85), (0.85, 0.55), 38.0, (1.0, 0.96, 0.9))
    area("fill_softbox", (0.75, -0.3, 0.55), (0.45, 0.7), 14.0, (0.86, 0.92, 1.0))
    area("rim_strip", (0.2, 0.75, 0.65), (0.8, 0.18), 20.0, (1.0, 0.97, 0.92))


def add_camera(scene):
    cam_data = bpy.data.cameras.new("swatch_cam")
    cam_data.lens = 85.0
    cam_data.sensor_width = 36.0
    cam = bpy.data.objects.new("swatch_cam", cam_data)
    scene.collection.objects.link(cam)
    cam.location = (0.0, -0.47, 0.18)
    target = Vector((0.0, 0.0, 0.045))
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam


def setup_cycles(scene, hdri_path, size, samples):
    scene.render.engine = "CYCLES"
    scene.render.use_persistent_data = True
    scene.render.resolution_x = size
    scene.render.resolution_y = int(round(size * 3 / 4))
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "WEBP"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"
    try:
        scene.render.image_settings.quality = 90
    except Exception:
        pass
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    try:
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
    except Exception:
        pass
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 4
    scene.cycles.transmission_bounces = 2
    scene.cycles.transparent_max_bounces = 4
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.015
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        pass
    scene.view_settings.exposure = 0.0

    gpu_ok = False
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for dtype in ("OPTIX", "CUDA"):
            try:
                prefs.compute_device_type = dtype
                prefs.get_devices()
                enabled = False
                for device in prefs.devices:
                    device.use = device.type != "CPU"
                    if device.use:
                        enabled = True
                if enabled:
                    scene.cycles.device = "GPU"
                    gpu_ok = True
                    break
            except Exception:
                continue
    except Exception:
        pass
    if not gpu_ok:
        scene.cycles.device = "CPU"


# ----------------------------------------------------------------------------- materials


def base_material(name, color, metallic, roughness):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    lin = srgb_to_linear(color)
    set_in(bsdf, ["Base Color"], (lin[0], lin[1], lin[2], 1.0))
    set_in(bsdf, ["Metallic"], metallic)
    set_in(bsdf, ["Roughness"], roughness)
    return mat, nt, bsdf


def add_noise(nt, scale, detail=3.0, roughness=0.5, distortion=0.0, coord="Object"):
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.noise_dimensions = "3D"
    noise.inputs["Scale"].default_value = scale
    noise.inputs["Detail"].default_value = detail
    noise.inputs["Roughness"].default_value = roughness
    noise.inputs["Distortion"].default_value = distortion
    nt.links.new(tex_coord.outputs[coord], noise.inputs["Vector"])
    return noise


def add_bump(nt, bsdf, height_socket, strength, distance):
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = strength
    bump.inputs["Distance"].default_value = distance
    nt.links.new(height_socket, bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return bump


def map_range(nt, input_socket, from_min, from_max, to_min, to_max):
    node = nt.nodes.new("ShaderNodeMapRange")
    node.inputs["From Min"].default_value = from_min
    node.inputs["From Max"].default_value = from_max
    node.inputs["To Min"].default_value = to_min
    node.inputs["To Max"].default_value = to_max
    nt.links.new(input_socket, node.inputs["Value"])
    return node.outputs["Result"]


def mix_color(nt, fac_socket, color_a, color_b, blend="MIX"):
    """Mixes two sRGB colours (or linear sockets) with a factor socket."""
    node = nt.nodes.new("ShaderNodeMixRGB")
    node.blend_type = blend
    la = srgb_to_linear(color_a) if isinstance(color_a, tuple) else color_a
    lb = srgb_to_linear(color_b) if isinstance(color_b, tuple) else color_b
    node.inputs["Color1"].default_value = (la[0], la[1], la[2], 1.0)
    node.inputs["Color2"].default_value = (lb[0], lb[1], lb[2], 1.0)
    nt.links.new(fac_socket, node.inputs["Fac"])
    return node.outputs["Color"]


def powder_material(name, color):
    mat, nt, bsdf = base_material(name, color, metallic=0.05, roughness=0.48)
    set_in(bsdf, ["Specular IOR Level", "Specular"], 0.5)
    set_in(bsdf, ["Coat Weight", "Clearcoat"], 0.04)
    set_in(bsdf, ["Coat Roughness", "Clearcoat Roughness"], 0.24)
    # Fine orange-peel grain from the powder spraying process.
    peel = add_noise(nt, 420.0, detail=3.5, roughness=0.55, distortion=0.25)
    add_bump(nt, bsdf, peel.outputs["Fac"], strength=0.24, distance=0.0012)
    rough = map_range(nt, peel.outputs["Fac"], 0.28, 0.72, 0.42, 0.56)
    nt.links.new(rough, bsdf.inputs["Roughness"])
    # Broad, subtle coat thickness variation.
    broad = add_noise(nt, 18.0, detail=3.0, roughness=0.5)
    colour = mix_color(
        nt,
        map_range(nt, broad.outputs["Fac"], 0.35, 0.65, 0.0, 0.16),
        color,
        (color[0] * 0.82, color[1] * 0.82, color[2] * 0.82),
    )
    nt.links.new(colour, bsdf.inputs["Base Color"])
    return mat


def brushed_material(name, color):
    mat, nt, bsdf = base_material(name, color, metallic=1.0, roughness=0.28)
    set_in(bsdf, ["Anisotropic"], 0.45)
    set_in(bsdf, ["Anisotropic Rotation"], 0.0)
    # Stretch the noise across X so the grain runs in one brushing direction.
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (1.1, 16.0, 16.0)
    nt.links.new(tex_coord.outputs["Object"], mapping.inputs["Vector"])
    streaks = nt.nodes.new("ShaderNodeTexNoise")
    streaks.noise_dimensions = "3D"
    streaks.inputs["Scale"].default_value = 46.0
    streaks.inputs["Detail"].default_value = 2.0
    streaks.inputs["Roughness"].default_value = 0.55
    nt.links.new(mapping.outputs["Vector"], streaks.inputs["Vector"])
    add_bump(nt, bsdf, streaks.outputs["Fac"], strength=0.22, distance=0.0009)
    rough = map_range(nt, streaks.outputs["Fac"], 0.25, 0.75, 0.23, 0.35)
    nt.links.new(rough, bsdf.inputs["Roughness"])
    # Larger soft streaks vary the brightness like a real brushed panel.
    broad_map = nt.nodes.new("ShaderNodeMapping")
    broad_map.inputs["Scale"].default_value = (0.7, 4.0, 4.0)
    nt.links.new(tex_coord.outputs["Object"], broad_map.inputs["Vector"])
    broad = nt.nodes.new("ShaderNodeTexNoise")
    broad.noise_dimensions = "3D"
    broad.inputs["Scale"].default_value = 12.0
    broad.inputs["Detail"].default_value = 2.0
    nt.links.new(broad_map.outputs["Vector"], broad.inputs["Vector"])
    light = (0.80, 0.82, 0.84)
    dark = (0.61, 0.63, 0.66)
    colour = mix_color(nt, broad.outputs["Fac"], dark, light)
    nt.links.new(colour, bsdf.inputs["Base Color"])
    return mat


def dark_steel_material(name, color):
    mat, nt, bsdf = base_material(name, color, metallic=1.0, roughness=0.45)
    # Mill scale mottling + dark pitting.
    mottle = add_noise(nt, 16.0, detail=5.0, roughness=0.62, distortion=0.35)
    pits = add_noise(nt, 150.0, detail=6.0, roughness=0.68, distortion=0.15)
    mix_h = nt.nodes.new("ShaderNodeMixRGB")
    mix_h.blend_type = "ADD"
    mix_h.inputs["Fac"].default_value = 0.5
    nt.links.new(mottle.outputs["Fac"], mix_h.inputs["Color1"])
    nt.links.new(pits.outputs["Fac"], mix_h.inputs["Color2"])
    add_bump(nt, bsdf, mix_h.outputs["Color"], strength=0.42, distance=0.0016)
    rough = map_range(nt, mottle.outputs["Fac"], 0.3, 0.7, 0.34, 0.58)
    nt.links.new(rough, bsdf.inputs["Roughness"])
    colour = mix_color(
        nt,
        map_range(nt, mottle.outputs["Fac"], 0.32, 0.68, 0.0, 1.0),
        (0.20, 0.20, 0.21),
        (0.34, 0.34, 0.35),
    )
    nt.links.new(colour, bsdf.inputs["Base Color"])
    return mat


def cream_material(name, color):
    mat, nt, bsdf = base_material(name, color, metallic=0.0, roughness=0.40)
    set_in(bsdf, ["Specular IOR Level", "Specular"], 0.45)
    set_in(bsdf, ["Coat Weight", "Clearcoat"], 0.07)
    set_in(bsdf, ["Coat Roughness", "Clearcoat Roughness"], 0.22)
    grain = add_noise(nt, 620.0, detail=3.0, roughness=0.55)
    add_bump(nt, bsdf, grain.outputs["Fac"], strength=0.09, distance=0.0006)
    rough = map_range(nt, grain.outputs["Fac"], 0.3, 0.7, 0.35, 0.46)
    nt.links.new(rough, bsdf.inputs["Roughness"])
    broad = add_noise(nt, 22.0, detail=3.0, roughness=0.5)
    colour = mix_color(
        nt,
        map_range(nt, broad.outputs["Fac"], 0.35, 0.65, 0.0, 0.10),
        color,
        (color[0] * 0.90, color[1] * 0.90, color[2] * 0.90),
    )
    nt.links.new(colour, bsdf.inputs["Base Color"])
    return mat


def gloss_material(name, color):
    mat, nt, bsdf = base_material(name, color, metallic=0.0, roughness=0.16)
    set_in(bsdf, ["Specular IOR Level", "Specular"], 0.5)
    set_in(bsdf, ["Coat Weight", "Clearcoat"], 0.95)
    set_in(bsdf, ["Coat Roughness", "Clearcoat Roughness"], 0.03)
    # A very gentle ripple in the clearcoat keeps the reflections from looking
    # mathematically perfect while staying mirror-glossy.
    ripple = add_noise(nt, 750.0, detail=2.0, roughness=0.5)
    add_bump(nt, bsdf, ripple.outputs["Fac"], strength=0.035, distance=0.0004)
    rough = map_range(nt, ripple.outputs["Fac"], 0.3, 0.7, 0.14, 0.19)
    nt.links.new(rough, bsdf.inputs["Roughness"])
    return mat


def rubber_material(name, color):
    mat, nt, bsdf = base_material(name, color, metallic=0.0, roughness=0.80)
    set_in(bsdf, ["Specular IOR Level", "Specular"], 0.34)
    # Pebbled tolex: Voronoi cells give raised leather-like grain, a finer
    # noise breaks up the cell edges so it reads as vinyl, not honeycomb.
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    voronoi = nt.nodes.new("ShaderNodeTexVoronoi")
    voronoi.feature = "F1"
    voronoi.distance = "EUCLIDEAN"
    voronoi.inputs["Scale"].default_value = 320.0
    try:
        voronoi.inputs["Randomness"].default_value = 1.0
    except Exception:
        pass
    nt.links.new(tex_coord.outputs["Object"], voronoi.inputs["Vector"])
    pebble = add_noise(nt, 900.0, detail=2.0, roughness=0.55)
    mix_h = nt.nodes.new("ShaderNodeMixRGB")
    mix_h.blend_type = "MULTIPLY"
    mix_h.inputs["Fac"].default_value = 0.35
    nt.links.new(voronoi.outputs["Distance"], mix_h.inputs["Color1"])
    nt.links.new(pebble.outputs["Fac"], mix_h.inputs["Color2"])
    add_bump(nt, bsdf, mix_h.outputs["Color"], strength=0.9, distance=0.0022)
    rough = map_range(nt, pebble.outputs["Fac"], 0.3, 0.7, 0.72, 0.9)
    nt.links.new(rough, bsdf.inputs["Roughness"])
    colour = mix_color(
        nt,
        map_range(nt, voronoi.outputs["Distance"], 0.2, 0.8, 0.0, 1.0),
        (0.030, 0.032, 0.038),
        (0.058, 0.061, 0.070),
    )
    nt.links.new(colour, bsdf.inputs["Base Color"])
    return mat


# ----------------------------------------------------------------------------- hardware finishes


def brass_finish_material(name, color):
    """Aged satin brass: warm metal with a subtle patina and fine grain."""
    mat, nt, bsdf = base_material(name, color, metallic=1.0, roughness=0.2)
    set_in(bsdf, ["Anisotropic"], 0.25)
    grain = add_noise(nt, 230.0, detail=3.0, roughness=0.55)
    add_bump(nt, bsdf, grain.outputs["Fac"], strength=0.09, distance=0.0006)
    rough = map_range(nt, grain.outputs["Fac"], 0.3, 0.7, 0.17, 0.26)
    nt.links.new(rough, bsdf.inputs["Roughness"])
    patina = add_noise(nt, 20.0, detail=4.0, roughness=0.6, distortion=0.3)
    colour = mix_color(
        nt,
        map_range(nt, patina.outputs["Fac"], 0.35, 0.7, 0.0, 0.22),
        color,
        (0.60, 0.43, 0.18),
    )
    nt.links.new(colour, bsdf.inputs["Base Color"])
    return mat


def nickel_finish_material(name, color):
    """Bright polished nickel/chrome with a tight mirror reflection."""
    mat, nt, bsdf = base_material(name, color, metallic=1.0, roughness=0.08)
    set_in(bsdf, ["Specular IOR Level", "Specular"], 0.5)
    micro = add_noise(nt, 520.0, detail=2.0, roughness=0.5)
    add_bump(nt, bsdf, micro.outputs["Fac"], strength=0.025, distance=0.0003)
    rough = map_range(nt, micro.outputs["Fac"], 0.3, 0.7, 0.06, 0.11)
    nt.links.new(rough, bsdf.inputs["Roughness"])
    return mat


def black_oxide_finish_material(name, color):
    """Black oxide: dark metal with a broad, soft satin sheen."""
    mat, nt, bsdf = base_material(name, color, metallic=0.9, roughness=0.34)
    set_in(bsdf, ["Specular IOR Level", "Specular"], 0.5)
    pitting = add_noise(nt, 170.0, detail=4.0, roughness=0.62, distortion=0.15)
    add_bump(nt, bsdf, pitting.outputs["Fac"], strength=0.14, distance=0.0008)
    rough = map_range(nt, pitting.outputs["Fac"], 0.3, 0.7, 0.27, 0.43)
    nt.links.new(rough, bsdf.inputs["Roughness"])
    mottle = add_noise(nt, 16.0, detail=4.0, roughness=0.55)
    colour = mix_color(
        nt,
        map_range(nt, mottle.outputs["Fac"], 0.35, 0.65, 0.0, 0.35),
        color,
        (0.045, 0.047, 0.055),
    )
    nt.links.new(colour, bsdf.inputs["Base Color"])
    return mat


# ----------------------------------------------------------------------------- colour presets


def preset_material(name, color, metallic, roughness):
    """Rich PBR surface for the colour preset balls (metals, paints, plastics)."""
    mat, nt, bsdf = base_material(name, color, metallic, roughness)
    if metallic >= 0.5:
        if roughness >= 0.27:
            # Satin / anodized metals: light directional brushing.
            tex_coord = nt.nodes.new("ShaderNodeTexCoord")
            mapping = nt.nodes.new("ShaderNodeMapping")
            mapping.inputs["Scale"].default_value = (1.1, 14.0, 14.0)
            nt.links.new(tex_coord.outputs["Object"], mapping.inputs["Vector"])
            grain = nt.nodes.new("ShaderNodeTexNoise")
            grain.noise_dimensions = "3D"
            grain.inputs["Scale"].default_value = 42.0
            grain.inputs["Detail"].default_value = 2.0
            grain.inputs["Roughness"].default_value = 0.55
            nt.links.new(mapping.outputs["Vector"], grain.inputs["Vector"])
            add_bump(nt, bsdf, grain.outputs["Fac"], strength=0.11, distance=0.0006)
            rough = map_range(
                nt, grain.outputs["Fac"], 0.3, 0.7, max(0.05, roughness - 0.05), roughness + 0.05
            )
            nt.links.new(rough, bsdf.inputs["Roughness"])
        else:
            # Polished metal: barely-there micro waviness in the mirror.
            micro = add_noise(nt, 520.0, detail=2.0, roughness=0.5)
            add_bump(nt, bsdf, micro.outputs["Fac"], strength=0.025, distance=0.0003)
            rough = map_range(
                nt, micro.outputs["Fac"], 0.3, 0.7, max(0.03, roughness - 0.015), roughness + 0.015
            )
            nt.links.new(rough, bsdf.inputs["Roughness"])
    else:
        # Paint / plastic / enamel: glossy coat over a fine painted grain.
        set_in(bsdf, ["Specular IOR Level", "Specular"], 0.48)
        set_in(bsdf, ["Coat Weight", "Clearcoat"], 0.12 + (1.0 - roughness) * 0.55)
        set_in(bsdf, ["Coat Roughness", "Clearcoat Roughness"], 0.04 + roughness * 0.16)
        grain = add_noise(nt, 640.0, detail=3.0, roughness=0.52)
        add_bump(nt, bsdf, grain.outputs["Fac"], strength=0.075, distance=0.0005)
        rough = map_range(
            nt, grain.outputs["Fac"], 0.3, 0.7, max(0.05, roughness - 0.03), roughness + 0.03
        )
        nt.links.new(rough, bsdf.inputs["Roughness"])
        broad = add_noise(nt, 18.0, detail=3.0, roughness=0.5)
        colour = mix_color(
            nt,
            map_range(nt, broad.outputs["Fac"], 0.35, 0.65, 0.0, 0.08),
            color,
            (color[0] * 0.88, color[1] * 0.88, color[2] * 0.88),
        )
        nt.links.new(colour, bsdf.inputs["Base Color"])
    return mat


MATERIAL_BUILDERS = {
    "Powder": powder_material,
    "Brushed": brushed_material,
    "DarkSteel": dark_steel_material,
    "Cream": cream_material,
    "Gloss": gloss_material,
    "Rubber": rubber_material,
}

FINISH_BUILDERS = {
    "Brass": brass_finish_material,
    "Nickel": nickel_finish_material,
    "BlackOxide": black_oxide_finish_material,
}


# ----------------------------------------------------------------------------- main


def render_material(scene, sphere, material, path, label):
    sphere.data.materials.clear()
    sphere.data.materials.append(material)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    scene.render.filepath = path
    print(f"PF_PROGRESS rendering {label} -> {path}", flush=True)
    bpy.ops.render.render(write_still=True)


def main():
    args = parse_args()
    scene = bpy.context.scene
    clear_scene()
    setup_cycles(scene, args.hdri, args.size, args.samples)
    setup_world(scene, args.hdri)
    add_studio_backdrop(scene)
    sphere = add_sphere(scene)
    add_lights(scene)
    add_camera(scene)

    for name, slug, color in SWATCHES:
        mat = MATERIAL_BUILDERS[name](f"swatch_{name}", color)
        render_material(
            scene,
            sphere,
            mat,
            os.path.join(args.out, "materials", f"{slug}.webp"),
            name,
        )

    for name, slug, color in FINISHES:
        mat = FINISH_BUILDERS[name](f"finish_{name}", color)
        render_material(
            scene,
            sphere,
            mat,
            os.path.join(args.out, "finishes", f"{slug}.webp"),
            name,
        )

    for slug, color, metallic, roughness in PRESETS:
        mat = preset_material(f"preset_{slug}", color, metallic, roughness)
        render_material(
            scene,
            sphere,
            mat,
            os.path.join(args.out, "presets", f"{slug}.webp"),
            slug,
        )

    print("PF_PROGRESS material swatches complete", flush=True)


if __name__ == "__main__":
    main()
