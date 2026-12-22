"""Pedal Forge — Cycles scene builder & renderer (run inside Blender headless).

Usage:
  blender --background --python bake_pedal.py -- --spec spec.json --out OUTDIR --fonts FONTDIR --hdri FILE.hdr

Builds the pedal from real-world dimensions (mm, scaled to Blender units) with detailed
hardware meshes (mini toggle, 3PDT-style footswitch, 1/4" panel jack, knurled knobs),
Principled BSDF materials and a studio HDRI, then renders with Cycles on the GPU:
  - faceplate.png (2048x1500 RGBA at 1x, scaled by asset_scale; transparent, dynamic parts hidden)
  - sprites/<id>-off.png & -on.png (scaled by asset_scale)
  - frames/<id>/0000..0100.png (knob filmstrip frames, scaled by asset_scale, assembled by the Rust app)
  - pedal-hero.png (1200x900 default; size, orbit and quality come from the spec)
"""
import bpy
import bmesh
import base64
import json
import math
import os
import struct
import tempfile
import sys
import time
import numpy as np
from mathutils import Matrix, Vector

S = 0.01  # 1 Blender unit = 10 mm → pedal ~ 0.06 x 0.11 x 0.031 m
GLOW_RADIUS_FACTOR = 4.2  # LED halo outer radius / lens core radius (matches preview)

# Cycles sample budget per quality preset. Standard matches the original bake.
QUALITY_SAMPLES = {
    "draft": {"hero": 32, "faceplate": 24, "sprite": 24, "frame": 12},
    "standard": {"hero": 128, "faceplate": 96, "sprite": 64, "frame": 28},
    "high": {"hero": 256, "faceplate": 192, "sprite": 128, "frame": 56},
}

HERO_SIZE_MIN = 64
HERO_SIZE_MAX = 8192

# ----------------------------------------------------------------------------- args


def parse_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    out = {"spec": "", "out": "", "fonts": "", "hdri": "", "comps": ""}
    i = 0
    while i < len(argv):
        k = argv[i].lstrip("-")
        if k in out and i + 1 < len(argv):
            out[k] = argv[i + 1]
            i += 2
        else:
            i += 1
    return out


def log(msg):
    print("PF_PROGRESS " + msg, flush=True)


# ----------------------------------------------------------------------------- materials


def srgb_to_linear(c):
    def ch(v):
        v = max(0.0, min(1.0, v))
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return (ch(c[0]), ch(c[1]), ch(c[2]))


def set_in(node, names, value):
    for n in names:
        if n in node.inputs:
            try:
                node.inputs[n].default_value = value
                return True
            except Exception:
                pass
    return False


def _gradient_material_setup(mat, gradient, coord="object", frame=None, emission=False):
    """Links a gradient colour into the Principled BSDF base/emission sockets."""
    g = normalize_gradient(gradient)
    if not g:
        return
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is None:
        return
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    if coord == "generated":
        nt.links.new(tc.outputs["Generated"], sep.inputs["Vector"])
        u_socket = sep.outputs["X"]
        v_socket = _math_node(nt, "SUBTRACT", 1.0, sep.outputs["Y"])
    else:
        # Sample in pedal-plane millimetres (ROOT local space) so every child
        # mesh of a part shares one gradient frame.
        try:
            tc.object = ROOT
        except Exception:
            pass
        nt.links.new(tc.outputs["Object"], sep.inputs["Vector"])
        frame = frame if isinstance(frame, dict) else {}
        cx = _safe_float(frame.get("cx", 0.0), 0.0)
        cz = _safe_float(frame.get("cz", 0.0), 0.0)
        hx = max(1e-4, _safe_float(frame.get("hx", 1.0), 1.0))
        hz = max(1e-4, _safe_float(frame.get("hz", 1.0), 1.0))
        du = _math_node(nt, "SUBTRACT", sep.outputs["X"], cx)
        u_socket = _math_node(
            nt, "ADD", _math_node(nt, "MULTIPLY", du, 1.0 / (2.0 * hx)), 0.5
        )
        dv = _math_node(nt, "ADD", sep.outputs["Y"], cz)
        v_socket = _math_node(
            nt, "ADD", _math_node(nt, "MULTIPLY", dv, -1.0 / (2.0 * hz)), 0.5
        )
    color_socket = build_gradient_nodes(nt, g, u_socket, v_socket)
    nt.links.new(color_socket, bsdf.inputs["Base Color"])
    if emission:
        for name in ("Emission Color", "Emission"):
            if name in bsdf.inputs:
                nt.links.new(color_socket, bsdf.inputs[name])
                break


def _transform_gradient(gradient, fn):
    """Returns a normalized copy of a gradient with every sRGB stop mapped."""
    g = normalize_gradient(gradient)
    if not g:
        return None
    return {
        "kind": g["kind"],
        "angle": g["angle"],
        "stops": [
            {"position": stop["position"], "color": list(fn(stop["color"]))}
            for stop in g["stops"]
        ],
    }


def make_material(name, color, metallic=0.0, roughness=0.5, emission=None, emission_strength=0.0,
                  coat=0.0, bump_scale=0.0, bump_strength=0.0,
                  gradient=None, gradient_coord="object", gradient_frame=None):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    lin = srgb_to_linear(color)
    set_in(bsdf, ["Base Color"], (lin[0], lin[1], lin[2], 1.0))
    set_in(bsdf, ["Metallic"], metallic)
    set_in(bsdf, ["Roughness"], roughness)
    if coat > 0.0:
        set_in(bsdf, ["Coat Weight", "Clearcoat"], coat)
        set_in(bsdf, ["Coat Roughness", "Clearcoat Roughness"], 0.08)
    if emission is not None:
        elin = srgb_to_linear(emission)
        set_in(bsdf, ["Emission Color", "Emission"], (elin[0], elin[1], elin[2], 1.0))
        set_in(bsdf, ["Emission Strength"], emission_strength)
    if bump_scale > 0.0 and bump_strength > 0.0:
        tex = nt.nodes.new("ShaderNodeTexNoise")
        tex.inputs["Scale"].default_value = bump_scale
        tex.inputs["Detail"].default_value = 4.0
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = 0.02
        nt.links.new(tex.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    if gradient:
        _gradient_material_setup(
            mat, gradient, gradient_coord, gradient_frame, emission is not None
        )
    return mat


def apply_art_material(mat, art):
    """Blend the imported PNG over the enclosure material using its alpha."""
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is None:
        return
    img = bpy.data.images.load(art["path"], check_existing=True)
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = "Linear"
    # Outside the image the base material shows through, matching the preview
    # rasterizer (Contain and panned box-net placements can leave gaps).
    tex.extension = "CLIP"
    mix = nt.nodes.new("ShaderNodeMixRGB")
    mix.blend_type = "MIX"
    base_in = bsdf.inputs["Base Color"]
    if base_in.is_linked:
        nt.links.new(base_in.links[0].from_socket, mix.inputs["Color1"])
    else:
        base = base_in.default_value
        mix.inputs["Color1"].default_value = (base[0], base[1], base[2], 1.0)
    nt.links.new(tex.outputs["Color"], mix.inputs["Color2"])
    nt.links.new(tex.outputs["Alpha"], mix.inputs["Fac"])
    nt.links.new(mix.outputs["Color"], bsdf.inputs["Base Color"])
    metallic_in = bsdf.inputs.get("Metallic")
    metallic = metallic_in.default_value if metallic_in is not None else 0.0
    # Printed artwork reads as paint, not bare metal: metallic * (1 - 0.85 * alpha)
    gain = nt.nodes.new("ShaderNodeMath")
    gain.operation = "MULTIPLY"
    gain.inputs[1].default_value = 0.85
    nt.links.new(tex.outputs["Alpha"], gain.inputs[0])
    inv = nt.nodes.new("ShaderNodeMath")
    inv.operation = "SUBTRACT"
    inv.inputs[0].default_value = 1.0
    nt.links.new(gain.outputs[0], inv.inputs[1])
    metal = nt.nodes.new("ShaderNodeMath")
    metal.operation = "MULTIPLY"
    metal.inputs[1].default_value = metallic
    nt.links.new(inv.outputs[0], metal.inputs[0])
    nt.links.new(metal.outputs[0], bsdf.inputs["Metallic"])


class Mats:
    def __init__(self):
        self.cache = {}

    def hardware(self, finish):
        key = "hw_" + finish
        if key in self.cache:
            return self.cache[key]
        if finish == "Brass":
            m = make_material(key, (0.82, 0.64, 0.34), metallic=1.0, roughness=0.2, bump_scale=180, bump_strength=0.06)
        elif finish == "Nickel":
            m = make_material(key, (0.86, 0.87, 0.88), metallic=1.0, roughness=0.1)
        else:
            m = make_material(key, (0.09, 0.09, 0.1), metallic=0.9, roughness=0.34, bump_scale=150, bump_strength=0.12)
        self.cache[key] = m
        return m

    def enclosure(self, material, color, art=None, gradient=None, gradient_frame=None):
        art_key = ""
        if art:
            art_key = "%s|%s|%s|%s|%s" % (
                art.get("path", ""),
                art.get("fit", "Cover"),
                art.get("rotation", 0),
                art.get("offset_x", 0.0),
                art.get("offset_y", 0.0),
                art.get("scale", 1.0),
            )
        grad = normalize_gradient(gradient) if material in ("Powder", "Cream", "Gloss", "Rubber") else None
        grad_key = json.dumps(grad, sort_keys=True) if grad else ""
        frame_key = json.dumps(gradient_frame, sort_keys=True) if gradient_frame else ""
        key = "enc_%s_%s_%s_%s_%s" % (material, color, art_key, grad_key, frame_key)
        if key in self.cache:
            return self.cache[key]
        opts = dict(gradient=grad, gradient_coord="object", gradient_frame=gradient_frame)
        if material == "Brushed":
            m = make_material(key, color, metallic=1.0, roughness=0.3, bump_scale=240, bump_strength=0.09, **opts)
        elif material == "DarkSteel":
            m = make_material(key, (0.28, 0.28, 0.29), metallic=1.0, roughness=0.45, bump_scale=120, bump_strength=0.25, **opts)
        elif material == "Cream":
            m = make_material(key, color, metallic=0.0, roughness=0.42, bump_scale=160, bump_strength=0.05, **opts)
        elif material == "Gloss":
            m = make_material(key, color, metallic=0.0, roughness=0.16, coat=0.85, **opts)
        elif material == "Rubber":
            m = make_material(key, color, metallic=0.0, roughness=0.85, bump_scale=130, bump_strength=0.5, **opts)
        else:
            m = make_material(key, color, metallic=0.08, roughness=0.48, bump_scale=150, bump_strength=0.08, **opts)
        if art:
            apply_art_material(m, art)
        self.cache[key] = m
        return m

    def simple(self, name, color, metallic=0.0, roughness=0.5, coat=0.0, emission=None, emission_strength=0.0,
               gradient=None, gradient_coord="object", gradient_frame=None, bump_scale=0.0, bump_strength=0.0):
        grad = normalize_gradient(gradient)
        grad_key = json.dumps(grad, sort_keys=True) if grad else ""
        frame_key = json.dumps(gradient_frame, sort_keys=True) if gradient_frame else ""
        key = "s_%s_%s_%s_%s_%s_%s_%s_%s_%s_%s" % (
            name, tuple(color), metallic, roughness, coat, emission_strength,
            grad_key, gradient_coord if grad else "", frame_key if grad else "",
            bump_scale,
        )
        if key in self.cache:
            return self.cache[key]
        m = make_material(
            key, color, metallic=metallic, roughness=roughness, coat=coat,
            emission=emission, emission_strength=emission_strength,
            bump_scale=bump_scale, bump_strength=bump_strength,
            gradient=grad, gradient_coord=gradient_coord, gradient_frame=gradient_frame,
        )
        self.cache[key] = m
        return m


# ----------------------------------------------------------------------------- geometry helpers

ROOT = None
MATS = None


def link_obj(obj, parent=None):
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = parent if parent is not None else ROOT
    return obj


def empty(name, x, y, z, parent=None):
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = 0.05
    link_obj(e, parent)
    e.location = (x, y, z)
    return e


def apply_bevel(obj, width, segments=3, angle=0.5):
    if width <= 0:
        return
    mod = obj.modifiers.new("bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = angle
    mod.harden_normals = True


def shade_smooth(obj):
    for p in obj.data.polygons:
        p.use_smooth = True


def mesh_object(name, verts, faces, mat, parent=None, smooth=True, bevel=0.0):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    obj = bpy.data.objects.new(name, me)
    link_obj(obj, parent)
    obj.data.materials.append(mat)
    if smooth:
        shade_smooth(obj)
    if bevel > 0:
        apply_bevel(obj, bevel, 3)
    return obj


def cyl(name, radius, depth, x, y, z, mat, parent=None, verts=64, axis="Z", bevel=0.0, smooth=True, scale_top=None):
    """Cylinder along Z (default), X or Y axis. (x,y,z) is the centre."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=verts,
                          radius1=radius, radius2=radius if scale_top is None else scale_top, depth=depth)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    link_obj(obj, parent)
    obj.data.materials.append(mat)
    obj.location = (x, y, z)
    if axis == "X":
        obj.rotation_euler = (0.0, math.radians(90), 0.0)
    elif axis == "Y":
        obj.rotation_euler = (math.radians(90), 0.0, 0.0)
    if smooth:
        shade_smooth(obj)
    if bevel > 0:
        apply_bevel(obj, bevel, 3)
    return obj


def torus(name, major, minor, x, y, z, mat, parent=None, axis="Z", major_seg=64, minor_seg=16):
    bm = bmesh.new()
    # create torus manually around Z
    verts = []
    for i in range(major_seg):
        a = 2 * math.pi * i / major_seg
        for j in range(minor_seg):
            b = 2 * math.pi * j / minor_seg
            r = major + minor * math.cos(b)
            verts.append((r * math.cos(a), r * math.sin(a), minor * math.sin(b)))
    faces = []
    for i in range(major_seg):
        for j in range(minor_seg):
            a = i * minor_seg + j
            b = i * minor_seg + (j + 1) % minor_seg
            c = ((i + 1) % major_seg) * minor_seg + (j + 1) % minor_seg
            d = ((i + 1) % major_seg) * minor_seg + j
            faces.append((a, b, c, d))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    obj = bpy.data.objects.new(name, me)
    link_obj(obj, parent)
    obj.data.materials.append(mat)
    shade_smooth(obj)
    obj.location = (x, y, z)
    if axis == "X":
        obj.rotation_euler = (0.0, math.radians(90), 0.0)
    elif axis == "Y":
        obj.rotation_euler = (math.radians(90), 0.0, 0.0)
    return obj


def rounded_rect_points(hw, hd, r, seg=10):
    pts = []
    corners = [(hw - r, hd - r, 0), (-(hw - r), hd - r, 90), (-(hw - r), -(hd - r), 180), (hw - r, -(hd - r), 270)]
    for cx, cy, start in corners:
        for i in range(seg + 1):
            a = math.radians(start + 90.0 * i / seg)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def rounded_prism(name, w, d, thick, corner, mat, z_bottom=0.0, bevel=1.4, parent=None):
    """Prism with rounded-rectangle footprint (local mm); height along +Z."""
    hw, hd = w * 0.5, d * 0.5
    pts = rounded_rect_points(hw, hd, corner, 10)
    n = len(pts)
    verts = [(x, y, z_bottom) for x, y in pts] + [(x, y, z_bottom + thick) for x, y in pts]
    faces = [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))]
    for i in range(n):
        j = (i + 1) % n
        faces.append((i, j, n + j, n + i))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    obj = bpy.data.objects.new(name, me)
    link_obj(obj, parent)
    obj.data.materials.append(mat)
    shade_smooth(obj)
    if bevel > 0:
        apply_bevel(obj, bevel, 3, angle=0.55)
    return obj


def art_image_uv(face_u, face_v, face_w, face_d, img_w, img_h, fit, rotation):
    """Maps top-face UVs (u right, v down) to image UVs (v down). Mirrors art.rs::image_uv."""
    x = (face_u - 0.5) * face_w
    z = (face_v - 0.5) * face_d
    r = rotation % 360
    if r == 90:
        rx, rz = z, -x
    elif r == 180:
        rx, rz = -x, -z
    elif r == 270:
        rx, rz = -z, x
    else:
        rx, rz = x, z
    if r in (90, 270):
        span_w, span_h = face_d, face_w
    else:
        span_w, span_h = face_w, face_d
    aspect = max(1.0, img_w) / max(1.0, img_h)
    if fit == "Stretch":
        show_w, show_h = span_w, span_h
    elif fit == "Cover":
        h = max(span_h, span_w / aspect)
        show_w, show_h = h * aspect, h
    else:
        h = min(span_h, span_w / aspect)
        show_w, show_h = h * aspect, h
    return (rx / max(1e-4, show_w) + 0.5, rz / max(1e-4, show_h) + 0.5)


def net_size(w, d, h):
    """Unfolded box-net size in millimetres. Mirrors art.rs::net_size."""
    return (w + 2.0 * h, d + 2.0 * h)


def net_fit_dims(net_w, net_h, img_w, img_h, fit, rotation):
    """Displayed image size over the net for a fit mode. Mirrors art.rs."""
    rotated = rotation in (90, 270)
    aspect = max(1.0, img_w) / max(1.0, img_h)
    if fit == "Stretch":
        return (net_h, net_w) if rotated else (net_w, net_h)
    if fit == "Cover":
        show_h = max(net_w, net_h / aspect) if rotated else max(net_h, net_w / aspect)
    else:
        show_h = min(net_w, net_h / aspect) if rotated else min(net_h, net_w / aspect)
    return (show_h * aspect, show_h)


def net_image_uv(net_u, net_v, w, d, enc_h, img_w, img_h, fit, rotation, offset_x, offset_y, scale=1.0):
    """Maps a box-net point to image UV. Mirrors art.rs::net_image_uv."""
    net_w, net_h = net_size(w, d, enc_h)
    fit_w, fit_h = net_fit_dims(net_w, net_h, img_w, img_h, fit, rotation)
    factor = max(1e-4, scale)
    show_w, show_h = fit_w * factor, fit_h * factor
    x = net_u - net_w * 0.5 - offset_x
    y = net_v - net_h * 0.5 - offset_y
    r = rotation % 360
    if r == 90:
        rx, ry = y, -x
    elif r == 180:
        rx, ry = -x, -y
    elif r == 270:
        rx, ry = -y, x
    else:
        rx, ry = x, y
    return (rx / max(1e-4, show_w) + 0.5, ry / max(1e-4, show_h) + 0.5)


def net_wall_side(nx, ny):
    """Wall flap from an outward normal in Blender local XY (y = -Rust z)."""
    if abs(ny) >= abs(nx):
        return 0 if ny > 0 else 2  # back / front
    return 1 if nx > 0 else 3  # right / left


def add_net_uv(obj, w, d, enc_h, art):
    """Adds the unfolded box-net UV map shared by preview and Cycles."""
    me = obj.data
    layer = me.uv_layers.new(name="UVMap")
    me.uv_layers.active_index = len(me.uv_layers) - 1
    uv_data = layer.data
    img_w = float(art.get("width") or 1)
    img_h = float(art.get("height") or 1)
    fit = art.get("fit", "Cover")
    rotation = int(art.get("rotation", 0)) % 360
    offset_x = float(art.get("offset_x") or 0.0)
    offset_y = float(art.get("offset_y") or 0.0)
    scale = float(art.get("scale") or 1.0)

    def top_net(co):
        return (enc_h + co.x + w * 0.5, enc_h + (-co.y) + d * 0.5)

    def wall_net(co, side):
        drop = max(0.0, enc_h - co.z)
        if side == 0:  # back (Rust z = -d/2 -> Blender +y)
            return (enc_h + co.x + w * 0.5, enc_h - drop)
        if side == 1:  # right
            return (enc_h + w + drop, enc_h + (-co.y) + d * 0.5)
        if side == 2:  # front
            return (enc_h + co.x + w * 0.5, enc_h + d + drop)
        return (enc_h - drop, enc_h + (-co.y) + d * 0.5)  # left

    for poly in me.polygons:
        normal = poly.normal
        is_top = normal.z > 0.5 or normal.z < -0.5
        side = 0 if is_top else net_wall_side(normal.x, normal.y)
        for loop_index in poly.loop_indices:
            co = me.vertices[me.loops[loop_index].vertex_index].co
            nu, nv = top_net(co) if is_top else wall_net(co, side)
            u, v = net_image_uv(
                nu, nv, w, d, enc_h, img_w, img_h, fit, rotation, offset_x, offset_y, scale
            )
            uv_data[loop_index].uv = (u, 1.0 - v)


# ----------------------------------------------------------------------------- builders


def build_enclosure(enc, grooves=None):
    w, d, h, corner = enc["w"], enc["d"], enc["h"], enc["corner"]
    gradient = enc.get("gradient")
    grad_frame = {
        "cx": 0.0, "cz": 0.0,
        "hx": max(0.05, w * 0.5), "hz": max(0.05, d * 0.5),
    }
    base_mat = MATS.enclosure(
        enc["material"], enc["color"], gradient=gradient, gradient_frame=grad_frame
    )
    art = enc.get("art")
    seam_mat = MATS.simple("seam", (0.015, 0.015, 0.018), roughness=0.8)
    screw_mat = MATS.simple("screw", (0.55, 0.55, 0.56), metallic=1.0, roughness=0.28)
    socket_mat = MATS.simple("socket", (0.02, 0.02, 0.022), metallic=0.3, roughness=0.6)
    seam_y = h * 0.70
    gap = 0.9
    lid_h = h - seam_y - gap
    objs = []
    lid = None
    if art:
        art_mat = MATS.enclosure(
            enc["material"], enc["color"], art,
            gradient=gradient, gradient_frame=grad_frame,
        )
        wrap_sides = bool(art.get("wrap_sides", True))
        for name, thick, z_bottom in (("body", seam_y, 0.0), ("lid", lid_h, seam_y + gap)):
            ob = rounded_prism(name, w, d, thick, corner, art_mat, z_bottom, 1.5)
            add_net_uv(ob, w, d, h, art)
            ob.data.materials.append(base_mat)
            for i, poly in enumerate(ob.data.polygons):
                if wrap_sides:
                    # Bottom stays plain; top and walls carry the wrap.
                    poly.material_index = 1 if i == 0 else 0
                else:
                    # Only the top face carries the artwork.
                    poly.material_index = 1 if i != 1 else 0
            if name == "lid":
                lid = ob
            objs.append(ob)
    else:
        objs.append(rounded_prism("body", w, d, seam_y, corner, base_mat, 0.0, 1.5))
        lid = rounded_prism("lid", w, d, lid_h, corner, base_mat, seam_y + gap, 1.5)
        objs.append(lid)
    # Slider grooves: boolean-cut each routed recess out of the lid top.
    if lid is not None and grooves:
        for gi, g in enumerate(grooves):
            hw, hl, depth = g["half_w"], g["half_l"], g["depth"]
            if hw <= 0 or hl <= 0 or depth <= 0:
                continue
            gx, gy = g["x"], g["y"]
            z0, z1 = h - depth, h + 1.0
            verts = [
                (gx - hw, gy - hl, z0), (gx + hw, gy - hl, z0),
                (gx + hw, gy + hl, z0), (gx - hw, gy + hl, z0),
                (gx - hw, gy - hl, z1), (gx + hw, gy - hl, z1),
                (gx + hw, gy + hl, z1), (gx - hw, gy + hl, z1),
            ]
            faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
            me = bpy.data.meshes.new("groove_cutter_%d" % gi)
            me.from_pydata(verts, [], faces)
            me.update()
            cutter = bpy.data.objects.new("groove_cutter_%d" % gi, me)
            link_obj(cutter, None)  # parented to ROOT, hidden from renders
            cutter.hide_render = True
            cutter.display_type = 'WIRE'
            mod = lid.modifiers.new("groove_%d" % gi, "BOOLEAN")
            mod.operation = 'DIFFERENCE'
            mod.solver = 'EXACT'
            mod.object = cutter
    objs.append(rounded_prism("seam", w - 0.8, d - 0.8, gap + 0.35, max(0.3, corner - 0.4), seam_mat, seam_y - 0.15, 0.0))
    if enc.get("screws", True):
        ix = max(2.0, w * 0.5 - (corner + 2.6))
        iy = max(2.0, d * 0.5 - (corner + 2.6))
        for sx in (-1, 1):
            for sy in (-1, 1):
                objs.append(cyl("screw_head", 2.35, 1.1, sx * ix, sy * iy, h + 0.25, screw_mat, verts=32, bevel=0.25))
                objs.append(cyl("screw_socket", 1.25, 0.25, sx * ix, sy * iy, h + 0.86, socket_mat, verts=6, bevel=0.05))
    return objs


def build_knob(p, top):
    """Knurled knob built from real dimensions (mm). Returns (empty, [objects])."""
    x, y = p["x"], -p["z"]
    r = p["size"] * 0.5
    h = max(6.0, r * 1.38)
    style = p.get("style", 0)
    color = p["color"]
    cm = max(0.0, min(1.0, p.get("color_metallic", 0.0)))
    cr = max(0.0, min(1.0, p.get("color_roughness", 0.36)))
    am = max(0.0, min(1.0, p.get("aux_metallic", 0.0)))
    ar = max(0.0, min(1.0, p.get("aux_roughness", 0.4)))
    gframe = p.get("gradient_frame")
    cg = p.get("color_gradient")
    ag = p.get("aux_gradient")
    body_mat = MATS.simple(
        "knob_%s_%s_%s" % (color, cm, cr), color,
        metallic=cm, roughness=cr, coat=0.35 * (1.0 - cm),
        gradient=cg, gradient_frame=gframe,
    )
    cap_col = [min(1.0, c * 1.18 + 0.05) for c in color]
    cap_grad = _transform_gradient(
        cg, lambda c: [min(1.0, c[0] * 1.18 + 0.05), min(1.0, c[1] * 1.18 + 0.05), min(1.0, c[2] * 1.18 + 0.05)]
    )
    cap_mat = MATS.simple(
        "knob_cap_%s_%s_%s" % (cap_col, cm, cr), cap_col,
        metallic=cm, roughness=cr, coat=0.5 * (1.0 - cm),
        gradient=cap_grad, gradient_frame=gframe,
    )
    ptr_mat = MATS.simple(
        "pointer_%s_%s_%s" % (p["aux_color"], am, ar), p["aux_color"],
        metallic=am, roughness=ar,
        gradient=ag, gradient_frame=gframe,
    )
    # child coordinates stay in local mm; ROOT applies the mm→BU scale
    root = empty("knob_" + p["name"], x, y, top - 0.3)

    seg = 256
    flutes = 0 if style == 2 else (22 if style == 0 else 20)
    depth = 0.0 if style == 2 else (r * 2 * 0.028 if style == 0 else r * 2 * 0.024)
    # profile rings: (z fraction, radius scale)
    rings = [(0.0, 1.0), (0.08, 1.0), (0.16, 1.0), (0.76, 1.0), (0.86, 0.975), (0.92, 0.93), (0.955, 0.86), (0.975, 0.72), (0.985, 0.5), (0.99, 0.2)]
    verts = []
    for fi, (t, rs) in enumerate(rings):
        z = h * t
        in_side = 0.18 <= t <= 0.80
        for i in range(seg):
            a = 2 * math.pi * i / seg
            rr = r * rs
            if in_side and flutes > 0:
                if style == 0:
                    k = 0.5 - 0.5 * math.cos(a * flutes)
                else:
                    k = max(0.5 - 0.5 * math.cos(a * flutes + z * 0.55), 0.5 - 0.5 * math.cos(a * flutes - z * 0.55))
                rr -= depth * k
            verts.append((rr * math.cos(a), rr * math.sin(a), z))
    # bottom center and top center
    n = len(rings) * seg
    verts.append((0.0, 0.0, 0.0))
    verts.append((0.0, 0.0, h))
    faces = []
    for fi in range(len(rings) - 1):
        for i in range(seg):
            j = (i + 1) % seg
            a = fi * seg + i
            b = fi * seg + j
            c = (fi + 1) * seg + j
            d = (fi + 1) * seg + i
            faces.append((a, b, c, d))
    bot_center = n
    top_center = n + 1
    for i in range(seg):
        j = (i + 1) % seg
        faces.append((bot_center, j, i))
        faces.append((top_center, (len(rings) - 1) * seg + i, (len(rings) - 1) * seg + j))
    body = mesh_object("knob_body", verts, faces, body_mat, parent=root, smooth=True)
    objs = [body]

    # two-tone top cap, lifted slightly above the body top so the pointer sits cleanly on it
    cap = cyl("knob_cap", r * 0.82, 0.9, 0.0, 0.0, h + 0.27, cap_mat, parent=root, verts=96, bevel=0.28)
    objs.append(cap)
    # pointer bar pointing toward +Y local (up-screen), sized by pointer_scale and lifted
    ps = max(0.3, min(2.5, p.get("pointer_scale", 1.0)))
    pw = max(0.5, r * 0.075 * ps)
    inner = r * 0.06
    length = r * 0.50 * ps
    pv = []
    hx, hy, hz = pw, length * 0.5, 0.135
    cy = inner + hy
    cz = h + 0.885
    for sx in (-1, 1):
        for sy in (-1, 1):
            for sz in (-1, 1):
                pv.append((sx * hx, cy + sy * hy, cz + sz * hz))
    pf = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    ptr = mesh_object("knob_pointer", pv, pf, ptr_mat, parent=root, smooth=True, bevel=0.08)
    objs.append(ptr)
    return root, objs


def build_toggle(p, top):
    x, y = p["x"], -p["z"]
    style = p.get("style", 0)
    # The built-in toggle is all hardware finish, lever included.
    hw = MATS.hardware(p["finish"])
    lever_mat = hw
    root = empty("toggle_" + p["name"], x, y, top)
    objs = []
    # Circular stepped base matching the built-in blueprint: washer disc, round
    # nut tier and short collar. No tall bushing ring around the lever.
    objs.append(cyl("t_washer", 7.5, 0.9, 0, 0, 0.45, hw, parent=root, verts=64, bevel=0.16))
    objs.append(cyl("t_nut", 4.5, 1.25, 0, 0, 1.375, hw, parent=root, verts=64, bevel=0.2))
    objs.append(cyl("t_collar", 2.8, 1.0, 0, 0, 2.4, hw, parent=root, verts=64, bevel=0.18))
    if style != 0:
        objs.append(torus("t_ring", 3.65, 0.55, 0, 0, 2.3, hw, parent=root))
    # lever pivot: tilts around the Y (depth) axis so it tips left/right on screen
    tilt = -0.34 if p.get("on", False) else 0.34
    pivot = empty("t_pivot", 0, 0, 2.9, parent=root)
    pivot.rotation_euler = (0.0, tilt, 0.0)
    # slim stem from z=-0.5 (inside the collar) to z=6.8, r 0.85 -> 0.78
    objs.append(cyl("t_lever", 0.85, 7.3, 0, 0, 3.15, lever_mat, parent=pivot, verts=32, bevel=0.14, scale_top=0.78))
    # ball tip: a clear round handle on a thin stem, as in the blueprint
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=16, radius=2.35)
    me = bpy.data.meshes.new("t_ball")
    bm.to_mesh(me)
    bm.free()
    ball = bpy.data.objects.new("t_ball", me)
    link_obj(ball, pivot)
    ball.data.materials.append(lever_mat)
    ball.location = (0, 0, 8.85)
    shade_smooth(ball)
    objs.append(ball)
    return root, {"objs": objs, "pivot": pivot}


def build_footswitch(p, top):
    x, y = p["x"], -p["z"]
    s = max(0.5, min(2.0, p.get("scale", 1.0)))
    hw = MATS.hardware(p["finish"])
    am = max(0.0, min(1.0, p.get("aux_metallic", 0.0)))
    ar = max(0.0, min(1.0, p.get("aux_roughness", 0.4)))
    cm = max(0.0, min(1.0, p.get("color_metallic", 0.0)))
    cr = max(0.0, min(1.0, p.get("color_roughness", 0.36)))
    gframe = p.get("gradient_frame")
    ring_mat = MATS.simple(
        "fs_ring_%s_%s_%s" % (p["aux_color"], am, ar), p["aux_color"],
        metallic=am, roughness=ar, coat=0.2 * (1.0 - am),
        gradient=p.get("aux_gradient"), gradient_frame=gframe,
    )
    cap_mat = MATS.simple(
        "fs_cap_%s_%s_%s" % (p["color"], cm, cr), p["color"],
        metallic=cm, roughness=cr, coat=0.45 * (1.0 - cm),
        gradient=p.get("color_gradient"), gradient_frame=gframe,
    )
    root = empty("footswitch_" + p["name"], x, y, top)
    objs = []
    objs.append(cyl("fs_ring", 13.9 * s, 1.5 * s, 0, 0, 0.75 * s, ring_mat, parent=root, verts=96, bevel=0.35 * s))
    objs.append(cyl("fs_hex", 11.4 * s, 3.0 * s, 0, 0, 2.5 * s, hw, parent=root, verts=6, bevel=0.32 * s))
    objs.append(cyl("fs_collar", 9.2 * s, 4.4 * s, 0, 0, 6.0 * s, hw, parent=root, verts=96, bevel=0.7 * s))
    objs.append(torus("fs_lip", 8.55 * s, 0.5 * s, 0, 0, 7.95 * s, hw, parent=root, major_seg=96))
    cap_root = empty("fs_cap_root", 0, 0, 0, parent=root)
    press_travel = p.get("press_travel", 3.0) * s
    if p.get("on", False):
        cap_root.location = (0, 0, -press_travel)
    # the cap body is hardware finish; only the circular top insert takes the cap colour
    objs.append(cyl("fs_cap", 7.25 * s, 3.8 * s, 0, 0, 9.7 * s, hw, parent=cap_root, verts=96, bevel=1.05 * s))
    tip_mat = cap_mat if p.get("cap_top_color", True) else hw
    objs.append(cyl("fs_cap_top", 5.1 * s, 0.32 * s, 0, 0, 11.72 * s, tip_mat, parent=cap_root, verts=96, bevel=0.14 * s))
    objs.append(cap_root)
    return root, {
        "objs": objs,
        "cap": cap_root,
        "press_travel": press_travel,
    }


def make_led_glow_material(name, color, outer_radius):
    """Camera-only soft circular halo matching the preview radial falloff."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    for node in list(nt.nodes):
        nt.nodes.remove(node)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    # Object coordinates are the quad's local XY plane (±outer_radius, z=0),
    # which stays robust for a flat two-dimensional mesh (unlike Generated,
    # whose degenerate Z axis is ambiguous).
    length = nt.nodes.new("ShaderNodeVectorMath")
    length.operation = "LENGTH"
    nt.links.new(tc.outputs["Object"], length.inputs[0])
    t = _math_node(nt, "DIVIDE", length.outputs["Value"], outer_radius)
    t = _math_node(nt, "MINIMUM", t, 1.0)
    falloff = _math_node(nt, "SUBTRACT", 1.0, t)
    falloff = _math_node(nt, "POWER", falloff, 2.2)
    # Fade in from the lens centre so the emissive lens stays crisp, matching
    # the preview's smoothstep(0, 0.35, t) core mask.
    u = _math_node(nt, "MINIMUM", _math_node(nt, "DIVIDE", t, 0.35), 1.0)
    core = _math_node(
        nt,
        "MULTIPLY",
        _math_node(nt, "MULTIPLY", u, u),
        _math_node(nt, "SUBTRACT", 3.0, _math_node(nt, "MULTIPLY", u, 2.0)),
    )
    alpha = _math_node(nt, "MULTIPLY", _math_node(nt, "MULTIPLY", falloff, core), 0.9)
    transparent = nt.nodes.new("ShaderNodeBsdfTransparent")
    emission = nt.nodes.new("ShaderNodeEmission")
    lin = srgb_to_linear(color)
    emission.inputs["Color"].default_value = (lin[0], lin[1], lin[2], 1.0)
    emission.inputs["Strength"].default_value = 2.4
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(alpha, mix.inputs["Fac"])
    nt.links.new(transparent.outputs["BSDF"], mix.inputs[1])
    nt.links.new(emission.outputs["Emission"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])
    return mat


def build_led_glow(p, core_radius, center_height):
    """Camera-facing glow billboard parented to ROOT so part rotation cannot tilt it."""
    outer_radius = max(0.1, core_radius * GLOW_RADIUS_FACTOR)
    verts = [
        (-outer_radius, -outer_radius, 0.0),
        (outer_radius, -outer_radius, 0.0),
        (outer_radius, outer_radius, 0.0),
        (-outer_radius, outer_radius, 0.0),
    ]
    mat = make_led_glow_material(
        "led_glow_%s_%s" % (p.get("name", "led"), p["color"]), p["color"], outer_radius
    )
    glow = mesh_object(
        "led_glow_" + p["name"], verts, [(0, 1, 2, 3)], mat,
        parent=ROOT, smooth=False,
    )
    cam_pitch = math.radians(72.0)
    cam_dir = Vector((0.0, -math.cos(cam_pitch), math.sin(cam_pitch))).normalized()
    glow.location = (p["x"], -p["z"], center_height)
    glow.rotation_mode = "QUATERNION"
    glow.rotation_quaternion = Vector((0.0, 0.0, 1.0)).rotation_difference(cam_dir)
    is_off = not bool(p.get("on", False))
    glow["pf_glow"] = True
    glow["pf_off"] = is_off
    glow.hide_render = is_off
    return glow


def build_led(p, top):
    x, y = p["x"], -p["z"]
    r0 = max(2.5, p["size"] * 0.5)
    s = r0 / 4.0
    bezel = MATS.hardware(p["finish"])
    gframe = p.get("gradient_frame")
    lens_off = MATS.simple(
        "led_off_%s" % p["aux_color"], p["aux_color"],
        metallic=0.0, roughness=0.16, coat=0.7,
        gradient=p.get("aux_gradient"), gradient_frame=gframe,
    )
    lens_on = make_material("led_on_" + str(p["color"]), p["color"], metallic=0.0, roughness=0.5, coat=0.0,
                            emission=p["color"], emission_strength=2.4,
                            gradient=p.get("color_gradient"), gradient_frame=gframe)
    root = empty("led_" + p["name"], x, y, top)
    objs = []
    objs.append(cyl("led_base", 4.3 * s, 1.1 * s, 0, 0, 0.55 * s, bezel, parent=root, verts=64, bevel=0.2 * s))
    objs.append(torus("led_bezel", 3.85 * s, 0.82 * s, 0, 0, 1.75 * s, bezel, parent=root, major_seg=72))
    lens = cyl("led_lens", 3.25 * s, 3.0 * s, 0, 0, 2.0 * s, lens_off, parent=root, verts=64)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=48, v_segments=24, radius=3.25 * s)
    me = bpy.data.meshes.new("led_dome")
    bm.to_mesh(me)
    bm.free()
    dome = bpy.data.objects.new("led_dome", me)
    link_obj(dome, root)
    dome.data.materials.append(lens_off)
    dome.location = (0, 0, 3.5 * s)
    dome.scale = (1, 1, 0.62)
    shade_smooth(dome)
    objs.extend([lens, dome])
    glow = build_led_glow(p, 3.25 * s, top + 3.5 * s)
    objs.append(glow)
    return root, {"objs": objs, "lens": [lens, dome], "off_mat": lens_off, "on_mat": lens_on, "glow": glow}


def build_jack(p, enc):
    """Flush 1/4" panel jack: washer + hex nut + low chamfered collar with a recessed dark bore."""
    w, d, h = enc["w"], enc["d"], enc["h"]
    wall = p.get("wall") or ("left" if p.get("side", -1) < 0 else "right")
    if wall == "left":
        x, y = -w * 0.5, -p["z"]
    elif wall == "right":
        x, y = w * 0.5, -p["z"]
    elif wall == "top":
        x, y = p["x"], d * 0.5
    else:
        x, y = p["x"], -d * 0.5
    hw = MATS.hardware(p["finish"])
    black = MATS.simple("jack_bore", (0.008, 0.008, 0.009), metallic=0.0, roughness=0.7)
    root = empty("jack_" + p["name"], x, y, h * 0.55)
    objs = []

    def tube_x(name, outer, r_in, x0, x1, mat, segs=64, smooth=True):
        """Annular prism around local X: `outer` is a radius or a list of (y,z) points."""
        if isinstance(outer, (int, float)):
            pts = [(outer * math.cos(2 * math.pi * i / segs), outer * math.sin(2 * math.pi * i / segs)) for i in range(segs)]
        else:
            pts = outer
        n = len(pts)
        vs = []
        for xx in (x0, x1):
            for (yy, zz) in pts:
                vs.append((xx, yy, zz))
        for xx in (x0, x1):
            for i in range(n):
                a = 2 * math.pi * i / n
                vs.append((xx, r_in * math.cos(a), r_in * math.sin(a)))
        fs = []

        def oi(ring, i):
            return (0 if ring == 0 else n) + (i % n)

        def ii(ring, i):
            return 2 * n + (0 if ring == 0 else n) + (i % n)

        for i in range(n):
            j = i + 1
            fs.append((oi(0, i), oi(0, j), oi(1, j), oi(1, i)))            # outer wall
            fs.append((ii(0, j), ii(0, i), ii(1, i), ii(1, j)))            # inner wall
            fs.append((oi(1, i), oi(1, j), ii(1, j), ii(1, i)))            # front ring, normal +X
            fs.append((oi(0, j), oi(0, i), ii(0, i), ii(0, j)))            # back ring, normal -X
        return mesh_object(name, vs, fs, mat, parent=root, smooth=smooth)

    # Flush panel jack: all rings are hollow so the bore really opens into the panel.
    # panel washer + hex nut + low collar (local +X = outward from the enclosure)
    objs.append(tube_x("j_washer", 6.2, 3.45, 0.0, 0.7, hw, 64, True))
    hex_pts = [(5.7 * math.cos(math.radians(30) + 2 * math.pi * i / 6),
                5.7 * math.sin(math.radians(30) + 2 * math.pi * i / 6)) for i in range(6)]
    objs.append(tube_x("j_hex", hex_pts, 4.2, 0.55, 2.05, hw, 6, False))
    r_in = 3.25
    x_end = 3.35
    objs.append(tube_x("j_collar", 4.6, r_in, 1.65, x_end, hw, 64, True))
    objs.append(torus("j_bezel", 4.36, 0.24, 3.30, 0, 0, hw, parent=root, axis="X", major_seg=72, minor_seg=10))

    # dark recessed bore: black inner wall from the rim down to a dark socket bottom
    # (sits just outside the panel plane so the solid enclosure wall is hidden)
    seg = 64
    x_bottom = 0.12
    ri = 14
    iv = []
    ifa = []
    for k in range(ri):
        zx = x_end - (x_end - x_bottom) * k / (ri - 1)
        for i in range(seg):
            a = 2 * math.pi * i / seg
            iv.append((zx, r_in * math.cos(a), r_in * math.sin(a)))
    for k in range(ri - 1):
        for i in range(seg):
            j = (i + 1) % seg
            a = k * seg + i
            b = k * seg + j
            c = (k + 1) * seg + j
            d = (k + 1) * seg + i
            ifa.append((a, b, c, d))
    objs.append(mesh_object("j_bore", iv, ifa, black, parent=root, smooth=True))
    # dark socket bottom at the end of the bore
    objs.append(cyl("j_plug", 3.30, 0.16, 0.04, 0, 0, black, parent=root, verts=48, axis="X"))
    return root, objs


# ----------------------------------------------------------------------------- build scene


# ----------------------------------------------------------------------------- standard components


def load_pfb_mesh(name, path, mat, parent=None):
    """Load a Pedal Forge binary mesh (.pfb): per-corner position + smooth normal, mm."""
    with open(path, "rb") as f:
        data = f.read()
    if len(data) < 8 or data[:4] != b"PFB1":
        raise RuntimeError("bad component mesh: %s" % path)
    ntri = struct.unpack_from("<I", data, 4)[0]
    arr = np.frombuffer(data, dtype="<f4", offset=8, count=ntri * 18).reshape(ntri, 3, 6)
    pos = arr[:, :, :3]
    nrm = arr[:, :, 3:]
    verts = pos.reshape(-1, 3).tolist()
    faces = [(3 * i, 3 * i + 1, 3 * i + 2) for i in range(ntri)]
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    for p in me.polygons:
        p.use_smooth = True
    try:
        me.normals_split_custom_set_from_vertices([tuple(v) for v in nrm.reshape(-1, 3).tolist()])
    except Exception:
        pass
    ob = bpy.data.objects.new(name, me)
    link_obj(ob, parent)
    ob.data.materials.append(mat)
    return ob


def indicator_material(p):
    aux = tuple(p.get("aux_color", [0.5, 0.5, 0.5]))
    am = max(0.0, min(1.0, p.get("aux_metallic", 0.0)))
    ar = max(0.0, min(1.0, p.get("aux_roughness", 0.4)))
    return MATS.simple(
        "knob_ind_%s_%s_%s" % (aux, am, ar), aux, metallic=am, roughness=ar,
        coat=0.2 * (1.0 - am),
        gradient=p.get("aux_gradient"), gradient_frame=p.get("gradient_frame"),
    )


def knob_radius_mm(p):
    # spec["size"] is the effective outer diameter (component diameter * scale).
    return max(1.0, p.get("size", 10.0) * 0.5)


def build_scale_objects(p, top, fonts):
    """Static dial / fader scale marks and labels from the shared Rust geometry."""
    geom = p.get("scale_geometry")
    if not isinstance(geom, dict):
        return []
    lines = geom.get("lines") or []
    circles = geom.get("circles") or []
    labels = geom.get("labels") or []
    if not lines and not circles and not labels:
        return []
    rot = math.radians(p.get("rotation", 0.0))
    name = str(p.get("name", "part"))
    root = empty("scale_" + name, p["x"], -p["z"], top + 0.06)
    root.rotation_euler = (0.0, 0.0, -rot)
    out = [root]
    scale_aux = tuple(p.get("scale_color", p.get("aux_color", [0.5, 0.5, 0.5])))
    am = max(0.0, min(1.0, p.get("aux_metallic", 0.0)))
    ar = max(0.0, min(1.0, p.get("aux_roughness", 0.4)))
    scale_grad = p.get("scale_gradient")
    mat = MATS.simple(
        "scale_marks_%s_%s_%s" % (scale_aux, am, ar), scale_aux,
        metallic=am, roughness=ar,
        gradient=scale_grad, gradient_frame=p.get("gradient_frame"),
    )
    verts = []
    faces = []

    def local(x, y):
        # Interface top view: x right, y down -> Blender x right, y up.
        return (x, -y, 0.0)

    def add_quad(x1, y1, x2, y2, width):
        dx = x2 - x1
        dy = y2 - y1
        ln = math.hypot(dx, dy)
        if ln < 1e-6 or width <= 0.0:
            return
        nx = -dy / ln * width * 0.5
        ny = dx / ln * width * 0.5
        base = len(verts)
        verts.extend([
            local(x1 + nx, y1 + ny),
            local(x1 - nx, y1 - ny),
            local(x2 - nx, y2 - ny),
            local(x2 + nx, y2 + ny),
        ])
        faces.append((base, base + 1, base + 2, base + 3))

    for line in lines:
        add_quad(
            float(line.get("x1", 0.0)), float(line.get("y1", 0.0)),
            float(line.get("x2", 0.0)), float(line.get("y2", 0.0)),
            float(line.get("width", 0.25)),
        )

    for circle in circles:
        cx = float(circle.get("cx", 0.0))
        cy = float(circle.get("cy", 0.0))
        r = float(circle.get("r", 0.0))
        if r <= 0.0:
            continue
        if circle.get("fill"):
            segs = 20
            base = len(verts)
            verts.append(local(cx, cy))
            for i in range(segs):
                a = 2.0 * math.pi * i / segs
                verts.append(local(cx + r * math.cos(a), cy + r * math.sin(a)))
            for i in range(segs):
                faces.append((base, base + 1 + i, base + 1 + ((i + 1) % segs)))
        else:
            width = float(circle.get("width", 0.25))
            segs = 48
            for i in range(segs):
                a0 = 2.0 * math.pi * i / segs
                a1 = 2.0 * math.pi * (i + 1) / segs
                add_quad(
                    cx + r * math.cos(a0), cy + r * math.sin(a0),
                    cx + r * math.cos(a1), cy + r * math.sin(a1),
                    width,
                )

    if verts and faces:
        mesh = mesh_object(
            "scale_marks_" + name, verts, faces, mat, parent=root, smooth=False
        )
        out.append(mesh)

    aux = scale_aux
    label_mat = MATS.simple(
        "scale_ink_%s" % (aux,), aux, metallic=0.0, roughness=0.55,
        gradient=scale_grad, gradient_frame=p.get("gradient_frame"),
    )
    for idx, label in enumerate(labels):
        text = str(label.get("text", ""))
        if not text:
            continue
        cu = bpy.data.curves.new("scale_label_%d" % idx, "FONT")
        cu.body = text
        cu.font = fonts[0] if fonts else None
        align = label.get("align", "Center")
        if align == "Left":
            cu.align_x = "LEFT"
        elif align == "Right":
            cu.align_x = "RIGHT"
        else:
            cu.align_x = "CENTER"
        cu.align_y = "CENTER"
        cu.size = float(label.get("size", 1.5)) * 1.38
        cu.extrude = 0.04
        ob = bpy.data.objects.new("scale_label_%d" % idx, cu)
        link_obj(ob, root)
        ob.location = (
            float(label.get("x", 0.0)),
            -float(label.get("y", 0.0)),
            0.06,
        )
        ob.data.materials.append(label_mat)
        out.append(ob)
    return out


def build_asset(p, top):
    """Image decal plane (embedded PNG data URL) lying on the faceplate."""
    root = empty("asset_" + p["name"], p["x"], -p["z"], top + 0.10)
    data_url = p.get("asset_data", "")
    if not data_url or "," not in data_url:
        return root, []
    try:
        raw = base64.b64decode(data_url.split(",", 1)[1])
    except Exception:
        return root, []
    safe = "".join(ch if ch.isalnum() else "_" for ch in str(p.get("id", "asset")))
    path = os.path.join(tempfile.gettempdir(), "pf_asset_%s.png" % safe)
    try:
        with open(path, "wb") as fh:
            fh.write(raw)
        img = bpy.data.images.load(path, check_existing=False)
    except Exception as e:
        print("asset image failed:", e)
        return root, []
    aspect = max(0.05, p.get("asset_aspect", 1.0))
    w = p.get("size", 8.0) * aspect
    h = p.get("size", 8.0)
    hw, hh = w * 0.5, h * 0.5
    me = bpy.data.meshes.new("asset_plane")
    me.from_pydata([(-hw, -hh, 0), (hw, -hh, 0), (hw, hh, 0), (-hw, hh, 0)], [], [(0, 1, 2, 3)])
    me.update()
    uv = me.uv_layers.new(name="UVMap")
    for loop, co in zip(uv.data, [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]):
        loop.uv = co
    mat = bpy.data.materials.new("asset_" + safe)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.extension = "CLIP"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
    set_in(bsdf, ["Roughness"], 0.55)
    set_in(bsdf, ["Specular IOR Level", "Specular"], 0.25)
    try:
        mat.blend_method = "BLEND"
    except Exception:
        pass
    me.materials.append(mat)
    ob = bpy.data.objects.new("asset_img_" + p["name"], me)
    link_obj(ob, root)
    ob.rotation_euler = (0.0, 0.0, -math.radians(p.get("rotation", 0.0)))
    return root, [ob]


def build_component(p, top, comps_dir):
    """Build a standard component (knob, toggle, LED housing, footswitch or slider) from CAD meshes."""
    kind = p.get("component_kind", "")
    x, y = p["x"], -p["z"]
    embed = p.get("embed", 0.0)
    s = max(0.5, min(2.0, p.get("scale", 1.0)))
    color = tuple(p["color"])
    cm = max(0.0, min(1.0, p.get("color_metallic", 0.0)))
    cr = max(0.0, min(1.0, p.get("color_roughness", 0.36)))
    aux = tuple(p.get("aux_color", [0.5, 0.5, 0.5]))
    am = max(0.0, min(1.0, p.get("aux_metallic", 0.0)))
    ar = max(0.0, min(1.0, p.get("aux_roughness", 0.4)))
    gframe = p.get("gradient_frame")
    cg = p.get("color_gradient")
    ag = p.get("aux_gradient")
    body_mat = MATS.simple(
        "comp_body_%s_%s_%s" % (color, cm, cr), color, metallic=cm, roughness=cr,
        coat=0.35 * (1.0 - cm), gradient=cg, gradient_frame=gframe,
    )
    hw = MATS.hardware(p["finish"])

    def role_mat(role, on=False):
        if role == "Metal":
            return hw
        if role == "BodyColor":
            return body_mat
        if role == "Accent":
            if kind == "led":
                if on:
                    return make_material("comp_led_on_" + str(color), color, metallic=0.0, roughness=0.5, coat=0.0,
                                         emission=color, emission_strength=2.4,
                                         gradient=cg, gradient_frame=gframe)
                return MATS.simple(
                    "comp_led_off_" + str(aux), aux, metallic=0.0, roughness=0.16, coat=0.7,
                    gradient=ag, gradient_frame=gframe,
                )
            # Footswitch LED ring (and slider pointers): pressing only moves the cap;
            # keep the accent material identical in both states.
            return MATS.simple("comp_accent_off_%s_%s_%s" % (aux, am, ar), aux, metallic=am, roughness=ar,
                               coat=0.25 * (1.0 - am), gradient=ag, gradient_frame=gframe)
        return hw

    root = empty("comp_" + p["name"], x, y, top - embed)
    objs = []
    rot = []
    theta = math.radians(135.0 - 270.0 * max(0.0, min(1.0, p.get("value", 0.5))))
    value = max(0.0, min(1.0, p.get("value", 0.5)))
    cap_root = None
    ring_objs = []
    tilt_pivot = None
    knob_pivot = None
    slide_root = None
    slide_travel = p.get("slide_travel", 0.0) * s
    static_objs = []
    static_root = None
    tilt_angle = -0.34 if p.get("on", False) else 0.34
    for m in p.get("component_meshes", []):
        path = os.path.join(comps_dir, m["file"])
        role = m.get("role", "Metal")
        if role == "BodyColor" and kind == "footswitch" and not p.get("cap_top_color", True):
            role = "Metal"
        zoff = m.get("z", 0.0) * s
        if m.get("slides"):
            if slide_root is None:
                slide_root = empty("comp_slide_" + p["name"], 0, 0, 0, parent=root)
                slide_root.location = (0.0, slide_travel * (value - 0.5), 0.0)
                objs.append(slide_root)
            ob = load_pfb_mesh(m["file"], path, role_mat(role), parent=slide_root)
            ob.scale = (s, s, s)
            ob.location = (0, 0, zoff)
            objs.append(ob)
            continue
        if kind == "slider":
            # Fixed slide-pot body stays with the faceplate (visible in the groove).
            if static_root is None:
                static_root = empty("comp_body_" + p["name"], x, y, top - embed, parent=None)
                static_objs.append(static_root)
            ob = load_pfb_mesh(m["file"], path, role_mat(role), parent=static_root)
            ob.scale = (s, s, s)
            ob.location = (0, 0, zoff)
            static_objs.append(ob)
            continue
        if m.get("rotates"):
            pivot = empty("comp_rot_" + p["name"], 0, 0, zoff, parent=root)
            pivot.rotation_euler = (0.0, 0.0, theta)
            ob = load_pfb_mesh(m["file"], path, role_mat(role), parent=pivot)
            ob.scale = (s, s, s)
            rot.append(pivot)
            if knob_pivot is None:
                knob_pivot = pivot
            objs.append(pivot)
        elif m.get("press"):
            if cap_root is None:
                cap_root = empty("comp_cap_" + p["name"], 0, 0, 0, parent=root)
                objs.append(cap_root)
            ob = load_pfb_mesh(m["file"], path, role_mat(role), parent=cap_root)
            ob.scale = (s, s, s)
            ob.location = (0, 0, zoff)
        elif m.get("tilt"):
            pv = m.get("pivot", [0.0, 0.0, 0.0])
            if tilt_pivot is None:
                tilt_pivot = empty("comp_tilt_" + p["name"], pv[0] * s, pv[1] * s, pv[2] * s, parent=root)
                tilt_pivot.rotation_euler = (0.0, tilt_angle, 0.0)
                objs.append(tilt_pivot)
            ob = load_pfb_mesh(m["file"], path, role_mat(role), parent=tilt_pivot)
            ob.scale = (s, s, s)
            ob.location = (0, 0, 0)
        else:
            mat = role_mat(role, on=bool(p.get("on", False))) if role == "Accent" else role_mat(role)
            ob = load_pfb_mesh(m["file"], path, mat, parent=root)
            ob.scale = (s, s, s)
            ob.location = (0, 0, zoff)
            if role == "Accent":
                ring_objs.append(ob)
        objs.append(ob)

    # The MTS-102-A2 CAD base has an open bushing bore; plug it just below the rim
    # with a dark mat so the faceplate colour does not show through around the lever.
    if kind == "toggle" and p.get("component") == "mts-102-a2":
        bore_mat = MATS.simple("comp_toggle_bore", (0.015, 0.015, 0.018),
                              metallic=0.0, roughness=0.7)
        objs.append(cyl("mts_bore_plug", 2.3 * s, 0.25 * s, 0.0, 0.0, 4.825 * s,
                        bore_mat, parent=root, verts=48))

    if kind == "knob":
        style = int(p.get("indicator_style", 0))
        if style > 0 and knob_pivot is not None:
            mat = indicator_material(p)
            if p.get("component") == "grayhill-947705-017":
                # Grayhill's pointer is the raised triangle bump on the model rim.
                topz = 1.4732 * s + 0.06
                tip = (0.0, 4.7244 * s)
                lft = (-1.1938 * s, 2.921 * s)
                rgt = (1.1938 * s, 2.921 * s)
                pv = [(tip[0], tip[1], topz), (lft[0], lft[1], topz), (rgt[0], rgt[1], topz),
                      (tip[0], tip[1], topz - 0.03), (lft[0], lft[1], topz - 0.03), (rgt[0], rgt[1], topz - 0.03)]
                pf = [(0, 1, 2), (3, 5, 4), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)]
                objs.append(mesh_object("knob_ind_grayhill", pv, pf, mat, parent=knob_pivot, smooth=False))
            else:
                rt = max(0.8, p.get("knob_top_radius", 4.5) * s)
                topz = max(0.5, p.get("knob_top_z", 5.0) * s) + 0.06
                if style == 1:
                    # Henson dot near the rim
                    objs.append(cyl("knob_ind_dot", max(0.45, rt * 0.16), 0.16, 0.0, rt * 0.62, topz + 0.08,
                                    mat, parent=knob_pivot, verts=24, bevel=0.04))
                elif style == 2:
                    # Asato: slim bar from near the centre to the rim
                    bw = max(0.25, rt * 0.065)
                    y0, y1 = rt * 0.10, rt * 0.72
                    pv = []
                    for sx in (-1, 1):
                        for sy in (y0, y1):
                            for sz in (0.02, 0.16):
                                pv.append((sx * bw, sy, topz + sz))
                    pf = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
                    objs.append(mesh_object("knob_ind_bar", pv, pf, mat, parent=knob_pivot, smooth=True,
                                            bevel=max(0.04, rt * 0.02)))
                else:
                    # Forge arrowhead
                    tip = (0.0, rt * 0.82)
                    lft = (-rt * 0.24, rt * 0.30)
                    rgt = (rt * 0.24, rt * 0.30)
                    pv = [(tip[0], tip[1], topz + 0.14), (lft[0], lft[1], topz + 0.14), (rgt[0], rgt[1], topz + 0.14),
                          (tip[0], tip[1], topz + 0.02), (lft[0], lft[1], topz + 0.02), (rgt[0], rgt[1], topz + 0.02)]
                    pf = [(0, 1, 2), (3, 5, 4), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)]
                    objs.append(mesh_object("knob_ind_arrow", pv, pf, mat, parent=knob_pivot, smooth=False))
        return root, {"objs": objs, "rot": rot}
    if kind == "toggle":
        if tilt_pivot is None:
            tilt_pivot = empty("comp_tilt_" + p["name"], 0, 0, 2.0 * s, parent=root)
            tilt_pivot.rotation_euler = (0.0, tilt_angle, 0.0)
            objs.append(tilt_pivot)
        return root, {"objs": objs, "pivot": tilt_pivot}
    if kind == "slider":
        return root, {
            "objs": objs,
            "slide": slide_root,
            "slide_travel": slide_travel,
            "static_objs": static_objs,
        }
    if kind == "led":
        lens_on = role_mat("Accent", on=True)
        lens_off = role_mat("Accent", on=False)
        lens_top = 0.0
        for ob in ring_objs:
            if ob.type == "MESH" and len(ob.data.vertices) > 0:
                max_z = max(v.co.z for v in ob.data.vertices)
                lens_top = max(lens_top, max_z * ob.scale.z + ob.location.z)
        lens_radius = max(0.1, p.get("size", 5.0) * 0.5)
        center_height = (top - embed) + max(0.8, lens_top * 0.75)
        glow = build_led_glow(p, lens_radius, center_height)
        objs.append(glow)
        return root, {
            "objs": objs,
            "lens": ring_objs,
            "on_mat": lens_on,
            "off_mat": lens_off,
            "glow": glow,
        }
    if kind == "footswitch":
        press_travel = p.get("press_travel", 3.0) * s
        if cap_root is not None and p.get("on", False):
            cap_root.location = (0, 0, -press_travel)
        ring_on = role_mat("Accent", on=True)
        ring_off = role_mat("Accent", on=False)
        for ob in ring_objs:
            ob.data.materials.clear()
            ob.data.materials.append(ring_on if p.get("on", False) else ring_off)
        return root, {
            "objs": objs,
            "cap": cap_root,
            "press_travel": press_travel,
            "ring_objs": ring_objs,
            "ring_on_mat": ring_on,
            "ring_off_mat": ring_off,
        }
    return root, {"objs": objs}


# Built-in label fonts: (regular file, bold file or None, natural weight)
BUILTIN_FONT_SPECS = [
    ("BarlowCondensed-SemiBold.ttf", None, 600),          # 0 Industrial condensed sans
    ("Anton-Regular.ttf", None, 400),                     # 1 Heavy impact display
    ("Montserrat-Regular.ttf", "Montserrat-Bold.ttf", 400),  # 2 Modern geometric sans
    ("Fredoka-Regular.ttf", "Fredoka-Bold.ttf", 400),     # 3 Friendly rounded sans
    ("PlayfairDisplay-Regular.ttf", "PlayfairDisplay-Bold.ttf", 400),  # 4 Elegant serif
    ("EBGaramond-Regular.ttf", "EBGaramond-Bold.ttf", 400),  # 5 Classic old-style serif
    ("AlfaSlabOne-Regular.ttf", None, 400),               # 6 Bold slab display
    ("Rye-Regular.ttf", None, 400),                       # 7 Western vintage
    ("SpaceMono-Regular.ttf", "SpaceMono-Bold.ttf", 400), # 8 Technical monospace
    ("KaushanScript-Regular.ttf", None, 400),             # 9 Brush script signature
    ("Righteous-Regular.ttf", None, 400),                 # 10 Retro rounded display
    ("Orbitron-Regular.ttf", "Orbitron-Bold.ttf", 400),   # 11 Sci-fi geometric
    ("StardosStencil-Regular.ttf", "StardosStencil-Bold.ttf", 400),  # 12 Industrial stencil
]


def transform_label_text(text, mode):
    if not isinstance(text, str) or not text:
        return text
    if mode == "Uppercase":
        return text.upper()
    if mode == "Lowercase":
        return text.lower()
    if mode == "Capitalize":
        out = []
        cap_next = True
        for ch in text:
            if ch.isspace() or ch in "-_/":
                out.append(ch)
                cap_next = True
            elif cap_next:
                out.append(ch.upper())
                cap_next = False
            else:
                out.append(ch)
        return "".join(out)
    return text


def load_builtin_fonts(fonts_dir):
    fonts = {}
    bold_fonts = {}
    natural_weights = {}
    fallback = None
    for idx, (reg_name, bold_name, weight) in enumerate(BUILTIN_FONT_SPECS):
        natural_weights[idx] = weight
        reg_path = os.path.join(fonts_dir, reg_name)
        reg_font = None
        try:
            reg_font = bpy.data.fonts.load(reg_path, check_existing=True)
        except Exception as e:
            log("WARN failed to load font %s: %s" % (reg_path, e))
        if reg_font is not None:
            fonts[idx] = reg_font
            if fallback is None:
                fallback = reg_font
        if bold_name:
            bold_path = os.path.join(fonts_dir, bold_name)
            try:
                bold_fonts[idx] = bpy.data.fonts.load(bold_path, check_existing=True)
            except Exception as e:
                log("WARN failed to load font %s: %s" % (bold_path, e))
    if fallback is None:
        try:
            fallback = bpy.data.fonts.load(
                os.path.join(fonts_dir, BUILTIN_FONT_SPECS[0][0]), check_existing=True
            )
        except Exception:
            fallback = None
    for idx in range(len(BUILTIN_FONT_SPECS)):
        if idx not in fonts:
            fonts[idx] = fallback
    if 0 not in fonts:
        fonts[0] = fallback
    return fonts, bold_fonts, natural_weights


def build_scene(spec, fonts_dir, comps_dir=""):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    global ROOT, MATS
    MATS = Mats()
    ROOT = empty("pedal_root", 0, 0, 0)
    ROOT.scale = (S, S, S)

    enc = spec["enclosure"]
    top = enc["h"]
    groups = {}
    parts_meta = []
    lid_thickness = top - top * 0.70 - 0.9
    grooves = []
    for gp in spec.get("parts", []):
        if gp.get("kind") != "Slider":
            continue
        gs = max(0.5, min(2.0, gp.get("scale", 1.0)))
        hw = gp.get("groove_half_w", 0.0) * gs
        hl = gp.get("groove_half_l", 0.0) * gs
        depth = max(0.0, min(gp.get("embed", 0.0), lid_thickness - 0.5))
        if hw > 0 and hl > 0 and depth > 0.05:
            grooves.append({
                "x": gp["x"], "y": -gp["z"],
                "half_w": hw, "half_l": hl, "depth": depth,
            })
    enc_objs = build_enclosure(enc, grooves)
    for o in enc_objs:
        o.parent = None
    # parent enclosure objects under root (their coords are already local mm)
    for o in enc_objs:
        o.parent = ROOT
    labels_objs = []
    # labels: Blender FONT objects on the top face
    fonts, bold_fonts, natural_weights = load_builtin_fonts(fonts_dir)
    custom_fonts = {}
    label_mat = MATS.simple("label_ink", (0.03, 0.025, 0.02), metallic=0.0, roughness=0.5)
    for i, lb in enumerate(spec.get("labels", [])):
        size = float(lb["size"])
        raw_font = lb.get("font", 0)
        try:
            font_idx = int(raw_font)
        except (TypeError, ValueError):
            font_idx = 0
        font_idx = max(0, min(len(BUILTIN_FONT_SPECS) - 1, font_idx))
        natural_weight = natural_weights.get(font_idx, 400)
        try:
            font_weight = float(lb.get("font_weight", 0) or 0)
        except (TypeError, ValueError):
            font_weight = 0.0
        eff_weight = font_weight if font_weight > 0 else natural_weight

        font = None
        custom_path = lb.get("font_path")
        if isinstance(custom_path, str) and custom_path and os.path.isfile(custom_path):
            if custom_path in custom_fonts:
                font = custom_fonts[custom_path]
            else:
                try:
                    font = bpy.data.fonts.load(custom_path, check_existing=True)
                except Exception as e:
                    log("WARN failed to load font %s: %s" % (custom_path, e))
                    font = None
                custom_fonts[custom_path] = font
            if font is not None:
                natural_weight = 400
                eff_weight = font_weight if font_weight > 0 else natural_weight
        if font is None:
            if eff_weight >= 650 and font_idx in bold_fonts:
                font = bold_fonts[font_idx]
            else:
                font = fonts.get(font_idx, fonts[0])
        if font is None:
            font = fonts[0]

        text = transform_label_text(lb.get("text", ""), lb.get("text_transform", "None"))
        cu = bpy.data.curves.new("label_%d" % i, "FONT")
        cu.body = text
        cu.font = font
        align = lb.get("text_align", "Center")
        if align == "Left":
            cu.align_x = "LEFT"
        elif align == "Right":
            cu.align_x = "RIGHT"
        else:
            cu.align_x = "CENTER"
        cu.align_y = "CENTER"
        cu.size = size * 1.38
        cu.extrude = 0.05
        try:
            letter_spacing = float(lb.get("letter_spacing", 0.0) or 0.0)
        except (TypeError, ValueError):
            letter_spacing = 0.0
        spacing_factor = max(0.1, 1.0 + letter_spacing * 2.0)
        cu.space_character = spacing_factor
        try:
            line_height = float(lb.get("line_height", 1.2))
        except (TypeError, ValueError):
            line_height = 1.2
        cu.space_line = max(0.5, line_height / 1.2)
        cu.shear = 0.2 if lb.get("italic", False) else 0.0
        weight_offset = (eff_weight - natural_weight) * size * 0.00035
        weight_offset = max(-size * 0.08, min(size * 0.12, weight_offset))
        cu.offset = weight_offset
        ob = bpy.data.objects.new("label_%d" % i, cu)
        link_obj(ob, ROOT)
        ob.location = (lb["x"], -lb["z"], top + 0.12)
        try:
            rotation = float(lb.get("rotation", 0.0) or 0.0)
        except (TypeError, ValueError):
            rotation = 0.0
        ob.rotation_euler = (0.0, 0.0, -math.radians(rotation))
        label_grad = normalize_gradient(lb.get("gradient"))
        if label_grad:
            m = MATS.simple(
                "label_ink_%s_grad" % lb["color"], lb["color"],
                metallic=0.0, roughness=0.5,
                gradient=label_grad, gradient_coord="generated",
            )
        else:
            m = MATS.simple("label_ink_%s" % lb["color"], lb["color"], metallic=0.0, roughness=0.5)
        ob.data.materials.append(m)
        labels_objs.append(ob)

        # Underline / strikethrough bars as thin quads in the label's local XY plane
        underline = bool(lb.get("underline", False))
        strikethrough = bool(lb.get("strikethrough", False))
        if underline or strikethrough:
            lines = text.splitlines() if isinstance(text, str) else [str(text or "")]
            max_chars = max((len(ln) for ln in lines), default=0)
            est_spacing = max(0.5, 1.0 + letter_spacing * 2.0)
            width = max(size * 0.5, max_chars * size * 1.38 * 0.5 * est_spacing)
            if align == "Left":
                x0, x1 = 0.0, width
            elif align == "Right":
                x0, x1 = -width, 0.0
            else:
                x0, x1 = -width / 2.0, width / 2.0
            thickness = max(0.06, size * 0.07)
            bar_specs = []
            if underline:
                bar_specs.append(("underline", -size * 0.55))
            if strikethrough:
                bar_specs.append(("strikethrough", -size * 0.05))
            for suffix, y_center in bar_specs:
                y0 = y_center - thickness / 2.0
                y1 = y_center + thickness / 2.0
                verts = [(x0, y0, 0.0), (x1, y0, 0.0), (x1, y1, 0.0), (x0, y1, 0.0)]
                bar = mesh_object(
                    "label_%d_%s" % (i, suffix), verts, [(0, 1, 2, 3)], m,
                    parent=ROOT, smooth=False,
                )
                bar.location = (lb["x"], -lb["z"], top + 0.12 + 0.01)
                bar.rotation_euler = (0.0, 0.0, -math.radians(rotation))
                labels_objs.append(bar)

    def apply_part_root(root, p, kind, scale_root=False):
        rot = math.radians(p.get("rotation", 0.0))
        if kind == "Jack":
            wall = p.get("wall") or ("left" if p.get("side", -1) < 0 else "right")
            yaw = {
                "right": 0.0,
                "left": math.pi,
                "top": math.pi * 0.5,
                "bottom": -math.pi * 0.5,
            }.get(wall, 0.0)
            root.rotation_euler = (rot, 0.0, yaw)
        else:
            root.rotation_euler = (0.0, 0.0, -rot)
        if scale_root:
            s = max(0.5, min(2.0, p.get("scale", 1.0)))
            root.scale = (s, s, s)

    for idx, p in enumerate(spec["parts"]):
        kind = p["kind"]
        if kind in ("Knob", "Slider"):
            enc_objs.extend(build_scale_objects(p, top, fonts))
        if kind == "Asset":
            root, objs = build_asset(p, top)
            groups[idx] = [root] + objs
            parts_meta.append({"kind": kind, "root": root})
            continue
        if p.get("component"):
            root, data = build_component(p, top, comps_dir)
            apply_part_root(root, p, kind)
            groups[idx] = [root] + data["objs"]
            if data.get("static_objs"):
                enc_objs.extend(data["static_objs"])
            parts_meta.append({"kind": kind, "root": root, "data": data})
            continue
        if kind == "Knob":
            root, objs = build_knob(p, top)
            apply_part_root(root, p, kind)
            groups[idx] = [root] + objs
            parts_meta.append({"kind": kind, "root": root})
        elif kind == "Toggle":
            root, data = build_toggle(p, top)
            apply_part_root(root, p, kind, scale_root=True)
            groups[idx] = [root] + data["objs"]
            parts_meta.append({"kind": kind, "data": data})
        elif kind == "Footswitch":
            root, data = build_footswitch(p, top)
            apply_part_root(root, p, kind)
            groups[idx] = [root] + data["objs"]
            parts_meta.append({"kind": kind, "data": data})
        elif kind == "Led":
            root, data = build_led(p, top)
            apply_part_root(root, p, kind)
            groups[idx] = [root] + data["objs"]
            parts_meta.append({"kind": kind, "data": data})
        elif kind == "Jack":
            root, objs = build_jack(p, enc)
            apply_part_root(root, p, kind, scale_root=True)
            groups[idx] = [root] + objs
            parts_meta.append({"kind": kind})

    return scene, enc_objs, labels_objs, groups, parts_meta


# ----------------------------------------------------------------------------- rendering helpers

def setup_cycles(scene, samples, hdri, transparent, width, height):
    scene.render.engine = "CYCLES"
    scene.render.use_persistent_data = True
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = transparent
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA" if transparent else "RGB"
    scene.render.image_settings.color_depth = "8"
    scene.render.image_settings.compression = 30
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
    scene.cycles.adaptive_threshold = 0.02
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        pass
    scene.view_settings.exposure = 0.0

    # GPU (OptiX preferred, then CUDA, else CPU)
    gpu_ok = False
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for dtype in ("OPTIX", "CUDA"):
            try:
                prefs.compute_device_type = dtype
                prefs.get_devices()
                enabled = False
                for d in prefs.devices:
                    d.use = d.type != "CPU"
                    if d.use:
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


def _bg_color(value, default):
    try:
        return [float(value[0]), float(value[1]), float(value[2])]
    except Exception:
        return list(default)


def _safe_float(value, default):
    try:
        v = float(value)
        if not math.isfinite(v):
            return default
        return v
    except Exception:
        return default


def normalize_gradient(gradient):
    """Normalizes a paint gradient; returns None when fewer than 2 stops."""
    if not isinstance(gradient, dict):
        return None
    raw_stops = gradient.get("stops")
    if not isinstance(raw_stops, list):
        return None
    stops = []
    for raw in raw_stops:
        if len(stops) >= 8:
            break
        if not isinstance(raw, dict):
            continue
        try:
            pos = _safe_float(raw.get("position", 0.0), None)
            if pos is None:
                continue
            color = raw.get("color")
            if not isinstance(color, (list, tuple)) or len(color) < 3:
                continue
            c = [_safe_float(color[i], None) for i in range(3)]
            if any(v is None for v in c):
                continue
        except Exception:
            continue
        stops.append({
            "position": max(0.0, min(100.0, pos)),
            "color": c,
        })
    if len(stops) < 2:
        return None
    stops.sort(key=lambda s: s["position"])
    kind = gradient.get("kind", "linear")
    if kind not in ("linear", "radial"):
        kind = "linear"
    angle = _safe_float(gradient.get("angle", 180.0), 180.0) % 360.0
    return {
        "kind": kind,
        "angle": angle,
        "stops": stops,
    }


def normalize_background(background):
    """Applies the same defaults as the Rust Background model so old specs work."""
    bg = background if isinstance(background, dict) else {}
    shadow = bg.get("shadow", 0.65)
    try:
        shadow = max(0.0, min(1.0, float(shadow)))
    except Exception:
        shadow = 0.65
    return {
        "color": _bg_color(
            bg.get("color", bg.get("top", bg.get("floor_color"))),
            [22.0 / 255.0, 26.0 / 255.0, 34.0 / 255.0],
        ),
        "gradient": normalize_gradient(bg.get("gradient")),
        "image": bg.get("image") if isinstance(bg.get("image"), dict) else None,
        "floor": bool(bg.get("floor", True)),
        "shadow": shadow,
        "visible": bool(bg.get("visible", True)),
    }


def _math_node(nt, operation, a=None, b=None, clamp=False):
    """Creates a scalar ShaderNodeMath and returns its value output socket."""
    node = nt.nodes.new("ShaderNodeMath")
    node.operation = operation
    node.use_clamp = clamp
    for idx, value in enumerate((a, b)):
        if value is None:
            continue
        if isinstance(value, (int, float)):
            node.inputs[idx].default_value = float(value)
        else:
            nt.links.new(value, node.inputs[idx])
    return node.outputs[0]


def build_gradient_nodes(nt, gradient, u_socket, v_down_socket):
    """Builds gradient nodes matching the FastStage SVG math and returns the Color output.

    `u_socket` is 0..1 left-to-right; `v_down_socket` is 0..1 top-to-bottom.
    """
    kind = gradient.get("kind", "linear")
    if kind == "radial":
        du = _math_node(nt, "SUBTRACT", u_socket, 0.5)
        dv = _math_node(nt, "SUBTRACT", v_down_socket, 0.5)
        x2 = _math_node(nt, "MULTIPLY", du, du)
        y2 = _math_node(nt, "MULTIPLY", dv, dv)
        dist = _math_node(nt, "SQRT", _math_node(nt, "ADD", x2, y2))
        t_socket = _math_node(nt, "DIVIDE", dist, math.sqrt(0.5), clamp=True)
    else:
        angle = math.radians(_safe_float(gradient.get("angle", 180.0), 180.0) % 360.0)
        sin_a = math.sin(angle)
        cos_a = math.cos(angle)
        denom = max(abs(sin_a) + abs(cos_a), 1e-5)
        du = _math_node(nt, "SUBTRACT", u_socket, 0.5)
        dv = _math_node(nt, "SUBTRACT", v_down_socket, 0.5)
        term_u = _math_node(nt, "MULTIPLY", du, sin_a)
        term_v = _math_node(nt, "MULTIPLY", dv, -cos_a)
        num = _math_node(nt, "ADD", term_u, term_v)
        t_socket = _math_node(
            nt, "ADD", _math_node(nt, "DIVIDE", num, denom), 0.5, clamp=True
        )

    stops = gradient.get("stops") or []
    entries = []
    first = stops[0]
    last = stops[-1]
    if first["position"] > 0.0:
        entries.append((0.0, first["color"]))
    for stop in stops:
        pos = max(0.0, min(100.0, float(stop["position"]))) / 100.0
        entries.append((pos, stop["color"]))
    if last["position"] < 100.0:
        entries.append((1.0, last["color"]))

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.interpolation = "LINEAR"
    cr = ramp.color_ramp
    first_lin = srgb_to_linear(entries[0][1])
    last_lin = srgb_to_linear(entries[-1][1])
    cr.elements[0].position = entries[0][0]
    cr.elements[0].color = (first_lin[0], first_lin[1], first_lin[2], 1.0)
    cr.elements[1].position = entries[-1][0]
    cr.elements[1].color = (last_lin[0], last_lin[1], last_lin[2], 1.0)
    for pos, color in entries[1:-1]:
        lin = srgb_to_linear(color)
        el = cr.elements.new(pos)
        el.color = (lin[0], lin[1], lin[2], 1.0)
    nt.links.new(t_socket, ramp.inputs["Fac"])
    return ramp.outputs["Color"]


def setup_camera_background(nt, bg_cam, background):
    """Drives the low-noise world colour seen by camera rays (backdrop only)."""
    bg = normalize_background(background)
    if not bg["visible"]:
        return
    lin = srgb_to_linear(bg["color"])
    image = bg["image"]
    if image and image.get("path") and os.path.isfile(image["path"]):
        # Mirror art::image_uv for the export frame aspect (1024x750). Window
        # coordinates are y-up; image_uv works in v-down face coordinates and
        # returns v-down image UVs, so flip both when setting up the nodes.
        face_w = 1024.0 / 750.0
        face_d = 1.0
        img_w = float(image.get("width") or 1)
        img_h = float(image.get("height") or 1)
        fit = image.get("fit", "Cover")
        rotation = int(image.get("rotation", 0)) % 360

        def window_to_image_uv(u, y):
            iu, iv = art_image_uv(u, 1.0 - y, face_w, face_d, img_w, img_h, fit, rotation)
            return (iu, 1.0 - iv)

        q00 = window_to_image_uv(0.0, 0.0)
        q10 = window_to_image_uv(1.0, 0.0)
        q01 = window_to_image_uv(0.0, 1.0)
        ax = (q10[0] - q00[0], q10[1] - q00[1])
        ay = (q01[0] - q00[0], q01[1] - q00[1])
        if rotation == 90:
            rot_z = math.radians(90.0)
            sx, sy = ax[1], -ay[0]
        elif rotation == 180:
            rot_z = math.radians(180.0)
            sx, sy = -ax[0], -ay[1]
        elif rotation == 270:
            rot_z = math.radians(270.0)
            sx, sy = -ax[1], ay[0]
        else:
            rot_z = 0.0
            sx, sy = ax[0], ay[1]

        tc = nt.nodes.new("ShaderNodeTexCoord")
        mapping = nt.nodes.new("ShaderNodeMapping")
        mapping.vector_type = "POINT"
        mapping.inputs["Location"].default_value = (q00[0], q00[1], 0.0)
        mapping.inputs["Rotation"].default_value = (0.0, 0.0, rot_z)
        mapping.inputs["Scale"].default_value = (sx, sy, 1.0)
        nt.links.new(tc.outputs["Window"], mapping.inputs["Vector"])
        try:
            img = bpy.data.images.load(image["path"], check_existing=True)
            tex = nt.nodes.new("ShaderNodeTexImage")
            tex.image = img
            tex.extension = "CLIP"
            tex.interpolation = "Linear"
            nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
            mix = nt.nodes.new("ShaderNodeMixRGB")
            mix.blend_type = "MIX"
            mix.inputs["Fac"].default_value = 1.0
            mix.inputs["Color1"].default_value = (lin[0], lin[1], lin[2], 1.0)
            nt.links.new(tex.outputs["Color"], mix.inputs["Color2"])
            nt.links.new(tex.outputs["Alpha"], mix.inputs["Fac"])
            nt.links.new(mix.outputs["Color"], bg_cam.inputs["Color"])
            return
        except Exception as e:
            print("Background image load failed:", e)
    if bg.get("gradient"):
        tc = nt.nodes.new("ShaderNodeTexCoord")
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        nt.links.new(tc.outputs["Window"], sep.inputs["Vector"])
        u_socket = sep.outputs["X"]
        v_down_socket = _math_node(nt, "SUBTRACT", 1.0, sep.outputs["Y"])
        color_socket = build_gradient_nodes(nt, bg["gradient"], u_socket, v_down_socket)
        nt.links.new(color_socket, bg_cam.inputs["Color"])
        return
    bg_cam.inputs["Color"].default_value = (lin[0], lin[1], lin[2], 1.0)


def setup_world_and_lights(scene, hdri_path, enc, background=None):
    world = bpy.data.worlds.new("world")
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
    except Exception as e:
        print("HDRI load failed:", e)
    bg_env.inputs["Strength"].default_value = 0.9
    nt.links.new(env.outputs["Color"], bg_env.inputs["Color"])
    bg_cam.inputs["Color"].default_value = (0.025, 0.03, 0.045, 1.0)
    bg_cam.inputs["Strength"].default_value = 1.0
    setup_camera_background(nt, bg_cam, background)
    nt.links.new(lp.outputs["Is Camera Ray"], mix.inputs["Fac"])
    nt.links.new(bg_env.outputs["Background"], mix.inputs[1])
    nt.links.new(bg_cam.outputs["Background"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])

    def area(name, loc, size, power, color=(1, 1, 1)):
        ld = bpy.data.lights.new(name, "AREA")
        ld.shape = "RECTANGLE"
        ld.size = size[0]
        ld.size_y = size[1]
        ld.energy = power
        ld.color = color
        ob = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(ob)
        ob.location = loc
        direction = Vector((0, 0, 0.25)) - Vector(loc)
        ob.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        return ob

    # studio area lights (in Blender units ~ meters)
    area("key_softbox", (-0.65, -0.55, 0.85), (0.85, 0.55), 38.0, (1.0, 0.96, 0.9))
    area("fill_softbox", (0.75, -0.3, 0.55), (0.45, 0.7), 14.0, (0.86, 0.92, 1.0))
    area("rim_strip", (0.2, 0.75, 0.65), (0.8, 0.18), 20.0, (1.0, 0.97, 0.92))


def build_studio_floor(scene, enc, background=None):
    """Adds the soft radial studio floor that receives cast shadows (hero only)."""
    bg = normalize_background(background)
    if not bg["floor"] or not bg["visible"]:
        return None
    w = float(enc.get("w", 60.5))
    d = float(enc.get("d", 112.0))
    max_dim = max(w, d)
    r_in = 0.55 * max_dim * S
    r_out = 1.0 * max_dim * S
    z = -0.0002  # just below the enclosure base (app y=0 maps to Blender z=0)

    me = bpy.data.meshes.new("studio_floor")
    me.from_pydata(
        [(-r_out, -r_out, z), (r_out, -r_out, z), (r_out, r_out, z), (-r_out, r_out, z)],
        [],
        [(0, 1, 2, 3)],
    )
    me.update()
    ob = bpy.data.objects.new("studio_floor", me)
    scene.collection.objects.link(ob)

    mat = bpy.data.materials.new("studio_floor")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    transparent = nt.nodes.new("ShaderNodeBsdfTransparent")
    mix = nt.nodes.new("ShaderNodeMixShader")

    lin = srgb_to_linear(bg["color"])
    set_in(bsdf, ["Base Color"], (lin[0], lin[1], lin[2], 1.0))
    set_in(bsdf, ["Metallic"], 0.0)
    set_in(bsdf, ["Roughness"], 0.7)
    set_in(bsdf, ["Specular IOR Level", "Specular"], 0.15)
    image = bg["image"]
    base_set = False
    if image and image.get("path") and os.path.isfile(image["path"]):
        try:
            img_w = float(image.get("width") or 1)
            img_h = float(image.get("height") or 1)
            fit = image.get("fit", "Cover")
            rotation = int(image.get("rotation", 0)) % 360
            def floor_to_image_uv(u, y):
                iu, iv = art_image_uv(u, 1.0 - y, 1.0, 1.0, img_w, img_h, fit, rotation)
                return (iu, 1.0 - iv)
            q00 = floor_to_image_uv(0.0, 0.0)
            q10 = floor_to_image_uv(1.0, 0.0)
            q01 = floor_to_image_uv(0.0, 1.0)
            ax = (q10[0] - q00[0], q10[1] - q00[1])
            ay = (q01[0] - q00[0], q01[1] - q00[1])
            if rotation == 90:
                rot_z = math.radians(90.0)
                sx, sy = ax[1], -ay[0]
            elif rotation == 180:
                rot_z = math.radians(180.0)
                sx, sy = -ax[0], -ay[1]
            elif rotation == 270:
                rot_z = math.radians(270.0)
                sx, sy = -ax[1], ay[0]
            else:
                rot_z = 0.0
                sx, sy = ax[0], ay[1]
            tc = nt.nodes.new("ShaderNodeTexCoord")
            norm = nt.nodes.new("ShaderNodeMapping")
            norm.vector_type = "POINT"
            norm.inputs["Location"].default_value = (0.5, 0.5, 0.0)
            norm.inputs["Scale"].default_value = (
                1.0 / (2.0 * r_out),
                1.0 / (2.0 * r_out),
                1.0,
            )
            nt.links.new(tc.outputs["Object"], norm.inputs["Vector"])
            mapping = nt.nodes.new("ShaderNodeMapping")
            mapping.vector_type = "POINT"
            mapping.inputs["Location"].default_value = (q00[0], q00[1], 0.0)
            mapping.inputs["Rotation"].default_value = (0.0, 0.0, rot_z)
            mapping.inputs["Scale"].default_value = (sx, sy, 1.0)
            nt.links.new(norm.outputs["Vector"], mapping.inputs["Vector"])
            img = bpy.data.images.load(image["path"], check_existing=True)
            tex = nt.nodes.new("ShaderNodeTexImage")
            tex.image = img
            tex.extension = "CLIP"
            tex.interpolation = "Linear"
            nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
            img_mix = nt.nodes.new("ShaderNodeMixRGB")
            img_mix.blend_type = "MIX"
            img_mix.inputs["Fac"].default_value = 1.0
            img_mix.inputs["Color1"].default_value = (lin[0], lin[1], lin[2], 1.0)
            nt.links.new(tex.outputs["Color"], img_mix.inputs["Color2"])
            nt.links.new(tex.outputs["Alpha"], img_mix.inputs["Fac"])
            nt.links.new(img_mix.outputs["Color"], bsdf.inputs["Base Color"])
            base_set = True
        except Exception as e:
            print("Floor image load failed:", e)
    if not base_set and bg.get("gradient"):
        tc_grad = nt.nodes.new("ShaderNodeTexCoord")
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        nt.links.new(tc_grad.outputs["Object"], sep.inputs["Vector"])
        inv_2r = 1.0 / (2.0 * r_out)
        u_socket = _math_node(
            nt, "ADD", _math_node(nt, "MULTIPLY", sep.outputs["X"], inv_2r), 0.5
        )
        # Plane local y maps to -app z, so v_down = -y / (2*r_out) + 0.5.
        v_down_socket = _math_node(
            nt, "ADD", _math_node(nt, "MULTIPLY", sep.outputs["Y"], -inv_2r), 0.5
        )
        color_socket = build_gradient_nodes(
            nt, bg["gradient"], u_socket, v_down_socket
        )
        nt.links.new(color_socket, bsdf.inputs["Base Color"])

    # Radial pool: opaque inside R_in, fading to transparent at R_out.
    texco = nt.nodes.new("ShaderNodeTexCoord")
    length = nt.nodes.new("ShaderNodeVectorMath")
    length.operation = "LENGTH"
    nt.links.new(texco.outputs["Object"], length.inputs[0])
    fade = nt.nodes.new("ShaderNodeMapRange")
    fade.clamp = True
    fade.interpolation_type = "LINEAR"
    fade.inputs["From Min"].default_value = r_in
    fade.inputs["From Max"].default_value = r_out
    fade.inputs["To Min"].default_value = 0.0
    fade.inputs["To Max"].default_value = 1.0
    nt.links.new(length.outputs["Value"], fade.inputs["Value"])

    # Shadow strength: shadow rays see the floor at opacity `shadow`
    # (shadow=1 full opaque shadow, shadow=0 transparent to shadow rays).
    lp = nt.nodes.new("ShaderNodeLightPath")
    one_minus_shadow = nt.nodes.new("ShaderNodeMath")
    one_minus_shadow.operation = "SUBTRACT"
    one_minus_shadow.use_clamp = True
    one_minus_shadow.inputs[0].default_value = 1.0
    one_minus_shadow.inputs[1].default_value = bg["shadow"]
    shadow_trans = nt.nodes.new("ShaderNodeMath")
    shadow_trans.operation = "MULTIPLY"
    nt.links.new(lp.outputs["Is Shadow Ray"], shadow_trans.inputs[0])
    nt.links.new(one_minus_shadow.outputs[0], shadow_trans.inputs[1])

    inv_fade = nt.nodes.new("ShaderNodeMath")
    inv_fade.operation = "SUBTRACT"
    inv_fade.inputs[0].default_value = 1.0
    nt.links.new(fade.outputs["Result"], inv_fade.inputs[1])
    extra = nt.nodes.new("ShaderNodeMath")
    extra.operation = "MULTIPLY"
    nt.links.new(shadow_trans.outputs[0], extra.inputs[0])
    nt.links.new(inv_fade.outputs[0], extra.inputs[1])
    fac = nt.nodes.new("ShaderNodeMath")
    fac.operation = "ADD"
    fac.use_clamp = True
    nt.links.new(fade.outputs["Result"], fac.inputs[0])
    nt.links.new(extra.outputs[0], fac.inputs[1])

    nt.links.new(fac.outputs[0], mix.inputs["Fac"])
    nt.links.new(bsdf.outputs["BSDF"], mix.inputs[1])
    nt.links.new(transparent.outputs["BSDF"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])
    ob.data.materials.append(mat)
    return ob


def apply_floor_shadow_strength(scene, floor, background=None):
    """Makes cast floor shadows respect the `shadow` strength in Cycles.

    The floor material's Is Shadow Ray transparency handles shadow rays that
    actually hit the floor, but a light's shadow onto the floor is blocked by
    the pedal. So for direct lights we split each light (using light linking)
    into one light for the rest of the scene at full energy, plus two floor-only
    lights: a shadow-casting copy at `shadow` and an unshadowed fill copy at
    `1 - shadow`. Lit areas keep the same total energy while shadowed floor
    points receive the unshadowed share.
    """
    bg = normalize_background(background)
    shadow = bg["shadow"]
    if floor is None or shadow >= 0.999:
        return
    try:
        bpy.context.view_layer.update()
    except Exception:
        pass
    floor_coll = bpy.data.collections.new("floor_receivers")
    floor_coll.objects.link(floor)
    others_coll = bpy.data.collections.new("non_floor_receivers")
    for ob in scene.objects:
        if ob is floor:
            continue
        if ob.type in ("MESH", "CURVE", "FONT", "SURFACE", "META"):
            others_coll.objects.link(ob)
    for ob in [o for o in scene.objects if o.type == "LIGHT"]:
        ld = ob.data
        if not ld.use_shadow or ld.energy <= 0.0:
            continue
        energy = ld.energy
        ob.light_linking.receiver_collection = others_coll
        if shadow > 0.0005:
            b_data = ld.copy()
            b_data.name = ld.name + "_floor_shadow"
            b_data.energy = energy * shadow
            b_data.use_shadow = True
            b_ob = bpy.data.objects.new(ob.name + "_floor_shadow", b_data)
            scene.collection.objects.link(b_ob)
            b_ob.matrix_world = ob.matrix_world.copy()
            b_ob.light_linking.receiver_collection = floor_coll
        if shadow < 0.9995:
            c_data = ld.copy()
            c_data.name = ld.name + "_floor_fill"
            c_data.energy = energy * (1.0 - shadow)
            c_data.use_shadow = False
            c_ob = bpy.data.objects.new(ob.name + "_floor_fill", c_data)
            scene.collection.objects.link(c_ob)
            c_ob.matrix_world = ob.matrix_world.copy()
            c_ob.light_linking.receiver_collection = floor_coll


def light_direction(yaw_deg, pitch_deg):
    """Emission direction in app world coordinates (x across, y up, z toward footswitch)."""
    yaw = math.radians(yaw_deg)
    pitch = math.radians(pitch_deg)
    cp = math.cos(pitch)
    return Vector((cp * math.sin(yaw), -math.sin(pitch), -cp * math.cos(yaw)))


def add_scene_lights(scene, lights):
    """Adds user light objects (Point/Sun/Spot/Area) like Blender's light data.

    App world is millimetres (y up, z toward the footswitch); Blender is
    (x, -z, y) * S, and the emission direction maps through the same axes."""
    for i, l in enumerate(lights or []):
        if not l.get("enabled", True):
            continue
        kind_name = l.get("kind", "Point")
        blender_kind = {"Point": "POINT", "Sun": "SUN", "Spot": "SPOT", "Area": "AREA"}.get(kind_name, "POINT")
        name = "light_%d_%s" % (i, l.get("name", kind_name))
        ld = bpy.data.lights.new(name, blender_kind)
        ld.energy = max(0.0, float(l.get("power", 60.0)))
        color = l.get("color", [1.0, 1.0, 1.0])
        ld.color = srgb_to_linear(color)
        size_bu = max(1.0, float(l.get("size", 25.0))) * S
        if blender_kind == "POINT":
            ld.shadow_soft_size = max(size_bu, 0.001)
        elif blender_kind == "AREA":
            ld.shape = "SQUARE"
            ld.size = max(size_bu, 0.005)
        elif blender_kind == "SPOT":
            ld.shadow_soft_size = max(size_bu, 0.001)
            ld.spot_size = math.radians(min(179.0, max(1.0, float(l.get("spot_angle", 45.0)))))
            ld.spot_blend = min(1.0, max(0.0, float(l.get("spot_blend", 0.15))))
        elif blender_kind == "SUN":
            ld.angle = math.radians(3.0)
        ob = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(ob)
        ob.location = (float(l.get("x", 0.0)) * S, -float(l.get("z", 0.0)) * S, float(l.get("y", 0.0)) * S)
        d = light_direction(float(l.get("yaw", 0.0)), float(l.get("pitch", 0.0)))
        bdir = Vector((d.x, -d.z, d.y))
        if bdir.length > 1e-6:
            ob.rotation_euler = bdir.to_track_quat("-Z", "Y").to_euler()


def make_camera(scene, name):
    cd = bpy.data.cameras.new(name)
    cam = bpy.data.objects.new(name, cd)
    scene.collection.objects.link(cam)
    scene.camera = cam
    return cam


def px_per_mm(w, d):
    return min((1024.0 - 90.0) / (w + 36.0), (750.0 - 84.0) / (d + 36.0))


RAY_VISIBILITY_PROPERTIES = (
    "visible_diffuse",
    "visible_glossy",
    "visible_transmission",
    "visible_volume_scatter",
    "visible_shadow",
)


def set_camera_visibility(objs, camera_visible):
    """Controls whether objects appear directly in the rendered image.

    Objects hidden from camera rays stay render-visible for diffuse, glossy,
    transmission and shadow rays, so they still light, shade and reflect in the
    subject. That lets a part rendered on its own pick up the enclosure,
    labels and neighbouring hardware exactly like the full hero render, while
    transparent exports only contain the requested objects.
    """
    for o in objs:
        if o.get("pf_glow", False):
            is_off = bool(o.get("pf_off", False))
            o.hide_render = is_off
            o.visible_camera = camera_visible and not is_off
            for prop in RAY_VISIBILITY_PROPERTIES:
                try:
                    setattr(o, prop, False)
                except Exception:
                    pass
            continue
        o.hide_render = False
        o.visible_camera = camera_visible
        for prop in RAY_VISIBILITY_PROPERTIES:
            try:
                setattr(o, prop, True)
            except Exception:
                pass


def set_visible(enc_objs, labels_objs, groups, visible_indices=None, show_labels=True, show_static=True):
    set_camera_visibility(enc_objs, show_static)
    set_camera_visibility(labels_objs, show_labels)
    for idx, objs in groups.items():
        vis = visible_indices is None or idx in visible_indices
        set_camera_visibility(objs, vis)


def render_to(scene, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


# ----------------------------------------------------------------------------- main


def configure_asset_camera(cam, w, d, h, aspect, projection="perspective", yaw_deg=0.0, pitch_deg=72.0):
    """Angled reference camera shared by the preview and every exported asset:
    yaw 0 deg (from the footswitch side), pitch 72 deg by default, 30 deg vertical
    FOV (perspective) or matching orthographic extent. The hero render can pass
    explicit orbit angles; faceplate and sprites keep the canonical defaults.
    Returns the full horizontal orthographic extent in Blender units (0 for perspective)."""
    radius = 0.5 * math.sqrt(w * w + d * d + h * h)
    dist = radius / math.sin(math.radians(15.0)) * 1.08 + 26.0
    yaw = math.radians(float(yaw_deg))
    pitch = math.radians(max(-90.0, min(90.0, float(pitch_deg))))
    cp = math.cos(pitch)
    sp = math.sin(pitch)
    # Matches the Rust preview camera: Rust (x, y up, z footswitch) maps to
    # Blender (x, -z, y), so the orbit direction is (cp*sin(yaw), -cp*cos(yaw), sp).
    direction = Vector((cp * math.sin(yaw), -cp * math.cos(yaw), sp)).normalized()
    target = Vector((0.0, 0.0, h * 0.36 * S))
    origin = target + direction * (dist * S)
    cam.location = origin
    right = Vector((math.cos(yaw), math.sin(yaw), 0.0))
    fwd = -direction
    up = right.cross(fwd)
    cam.rotation_euler = Matrix((right, up, -fwd)).transposed().to_euler()
    cam.data.sensor_width = 36.0
    cam.data.sensor_fit = "HORIZONTAL"
    cam.data.shift_x = 0.0
    cam.data.shift_y = 0.0
    ortho_scale = 0.0
    if projection == "orthographic":
        # Match the Rust orthographic preview: the full horizontal extent is the
        # same as the perspective frustum width at the target plane.
        ortho_scale = 2.0 * dist * math.tan(math.radians(15.0)) * aspect * S
        cam.data.type = "ORTHO"
        cam.data.ortho_scale = ortho_scale
    else:
        cam.data.type = "PERSP"
        cam.data.lens = 18.0 / (math.tan(math.radians(15.0)) * aspect)
    return ortho_scale


def configure_sprite_camera(cam, frame_logical, cx, cy, projection="perspective", ortho_scale=0.0):
    """Window the full angled camera on the logical (cx, cy) point without changing
    the projection: a square frame of `frame_logical` logical units."""
    if projection == "orthographic":
        cam.data.ortho_scale = ortho_scale * (frame_logical / 1024.0)
    else:
        cam.data.lens = 18.0 / (math.tan(math.radians(15.0)) * (frame_logical / 750.0))
    cam.data.shift_x = (cx - 512.0) / frame_logical
    cam.data.shift_y = (375.0 - cy) / frame_logical


def main():
    args = parse_args()
    spec = json.load(open(args["spec"], "r"))
    out = args["out"]
    os.makedirs(out, exist_ok=True)
    t0 = time.time()
    scene, enc_objs, labels_objs, groups, parts_meta = build_scene(spec, args["fonts"], args.get("comps", ""))
    enc = spec["enclosure"]
    w, d, h = enc["w"], enc["d"], enc["h"]
    ppm = px_per_mm(w, d)
    background = spec.get("background")
    bg_config = normalize_background(background)
    # The Background layer eye controls whether the studio backdrop exists at
    # all; the export option controls whether it is rendered into the hero and
    # exported as the separate background.png asset. Individual assets always
    # stay transparent for compositing.
    backdrop_visible = bg_config["visible"]
    include_background = bool(spec.get("render_background", True)) and backdrop_visible
    scene_background = dict(background) if isinstance(background, dict) else {}
    scene_background["visible"] = backdrop_visible
    render_background = dict(scene_background)
    render_background["visible"] = include_background
    floor = build_studio_floor(scene, enc, scene_background)
    if floor is not None:
        # Assets stay transparent: the floor still bounces light onto them but
        # only the background plate and hero show it to the camera.
        set_camera_visibility([floor], False)
    setup_world_and_lights(scene, args["hdri"], enc, render_background)
    add_scene_lights(scene, spec.get("lights", []))
    log("Scene built (%d parts)" % len(parts_meta))

    projection = spec.get("projection", "orthographic")
    if projection not in ("perspective", "orthographic"):
        projection = "orthographic"
    quality = spec.get("quality", "standard")
    samples = QUALITY_SAMPLES.get(quality, QUALITY_SAMPLES["standard"])
    asset_scale = float(spec.get("asset_scale", 1.0))
    if not math.isfinite(asset_scale) or asset_scale <= 0.0:
        asset_scale = 1.0
    asset_scale = max(0.1, min(8.0, asset_scale))
    hero_cfg = spec.get("hero") or {}
    hero_w = max(HERO_SIZE_MIN, min(HERO_SIZE_MAX, int(hero_cfg.get("width", 1200))))
    hero_h = max(HERO_SIZE_MIN, min(HERO_SIZE_MAX, int(hero_cfg.get("height", 900))))
    hero_cam = spec.get("hero_camera") or {}
    hero_yaw = float(hero_cam.get("yaw", 0.0))
    hero_pitch = float(hero_cam.get("pitch", 72.0))
    if not math.isfinite(hero_yaw):
        hero_yaw = 0.0
    if not math.isfinite(hero_pitch):
        hero_pitch = 72.0
    face_w = max(64, int(round(2048 * asset_scale)))
    face_h = max(64, int(round(1500 * asset_scale)))

    # ---------------- faceplate (angled camera, same as the preview) ----------------
    setup_cycles(scene, samples=samples["faceplate"], hdri=args["hdri"], transparent=True, width=face_w, height=face_h)
    cam = make_camera(scene, "cam_angled")
    ortho_scale = configure_asset_camera(cam, w, d, h, face_w / float(face_h), projection)
    dyn = [i for i, pm in enumerate(parts_meta) if pm["kind"] in ("Knob", "Toggle", "Led", "Footswitch", "Slider")]
    set_visible(enc_objs, labels_objs, groups, visible_indices=None, show_labels=False, show_static=True)
    # Hide dynamic parts from the camera, keep jacks and assets. The hidden
    # parts still cast shadows and reflect onto the faceplate so the composite
    # matches the hero render's lighting.
    for idx in dyn:
        set_camera_visibility(groups[idx], False)
    # Labels are baked to their own transparent overlay, so keep them out of
    # the faceplate pass entirely (including shadows and reflections).
    for ob in labels_objs:
        ob.hide_render = True
    log(
        "Rendering faceplate (%s, Cycles, %d samples, %dx%d, scale %.2fx)…"
        % (projection, samples["faceplate"], face_w, face_h, asset_scale)
    )
    render_to(scene, os.path.join(out, "faceplate.png"))
    for ob in labels_objs:
        ob.hide_render = False
    log("faceplate done (%.1fs)" % (time.time() - t0))

    # ---------------- part sprites ----------------
    for idx, p in enumerate(spec["parts"]):
        kind = p["kind"]
        if kind in ("Jack", "Asset"):
            continue
        part_id = p.get("id") or ("part-%d" % idx)
        # Angled-camera window around the part's projected position (computed by
        # the Rust core so sprites and layout coordinates share one source).
        frame_logical = int(p.get("frame_logical", 64))
        cx = float(p.get("sprite_x", 512.0))
        cy = float(p.get("sprite_y", 375.0))
        frame_px = max(16, int(round(frame_logical * 2 * asset_scale)))
        configure_sprite_camera(cam, frame_logical, cx, cy, projection, ortho_scale)
        set_visible(enc_objs, labels_objs, groups, visible_indices={idx}, show_labels=False, show_static=False)
        if kind == "Knob":
            setup_cycles(scene, samples=samples["frame"], hdri=args["hdri"], transparent=True, width=frame_px, height=frame_px)
            data = parts_meta[idx].get("data", {})
            rot_objs = data.get("rot") or [parts_meta[idx]["root"]]
            fdir = os.path.join(out, "frames", part_id)
            os.makedirs(fdir, exist_ok=True)
            log("Rendering knob filmstrip %s (101 frames @ %dpx)…" % (p.get("name", part_id), frame_px))
            for i in range(101):
                ang = math.radians(135.0 - 270.0 * i / 100.0)
                for ob in rot_objs:
                    ob.rotation_euler = (0.0, 0.0, ang)
                scene.render.filepath = os.path.join(fdir, "%04d.png" % i)
                bpy.ops.render.render(write_still=True)
            for ob in rot_objs:
                ob.rotation_euler = (0, 0, 0)
            log("knob %s done (%.1fs)" % (p.get("name", part_id), time.time() - t0))
        elif kind == "Slider":
            setup_cycles(scene, samples=samples["frame"], hdri=args["hdri"], transparent=True, width=frame_px, height=frame_px)
            data = parts_meta[idx].get("data", {})
            slide = data.get("slide")
            travel = data.get("slide_travel", 0.0)
            fdir = os.path.join(out, "frames", part_id)
            os.makedirs(fdir, exist_ok=True)
            log("Rendering slider filmstrip %s (101 frames @ %dpx)…" % (p.get("name", part_id), frame_px))
            for i in range(101):
                if slide is not None:
                    slide.location = (0.0, travel * (i / 100.0 - 0.5), 0.0)
                scene.render.filepath = os.path.join(fdir, "%04d.png" % i)
                bpy.ops.render.render(write_still=True)
            if slide is not None:
                slide.location = (0.0, travel * (max(0.0, min(1.0, p.get("value", 0.5))) - 0.5), 0.0)
            log("slider %s done (%.1fs)" % (p.get("name", part_id), time.time() - t0))
        elif kind == "Toggle":
            setup_cycles(scene, samples=samples["sprite"], hdri=args["hdri"], transparent=True, width=frame_px, height=frame_px)
            data = parts_meta[idx]["data"]
            pivot = data["pivot"]
            for on, suffix in ((False, "off"), (True, "on")):
                pivot.rotation_euler = (0.0, -0.34 if on else 0.34, 0.0)
                render_to(scene, os.path.join(out, "sprites", "%s-%s.png" % (part_id, suffix)))
            pivot.rotation_euler = (0, 0.34, 0)
        elif kind == "Footswitch":
            setup_cycles(scene, samples=samples["sprite"], hdri=args["hdri"], transparent=True, width=frame_px, height=frame_px)
            data = parts_meta[idx]["data"]
            cap = data["cap"]
            ring_objs = data.get("ring_objs", [])
            travel = data.get("press_travel", 3.0)
            for on, suffix in ((False, "off"), (True, "on")):
                cap.location = (0, 0, -travel if on else 0.0)
                if ring_objs:
                    mat = data["ring_on_mat"] if on else data["ring_off_mat"]
                    for ob in ring_objs:
                        ob.data.materials.clear()
                        ob.data.materials.append(mat)
                render_to(scene, os.path.join(out, "sprites", "%s-%s.png" % (part_id, suffix)))
            cap.location = (0, 0, 0)
            for ob in ring_objs:
                ob.data.materials.clear()
                ob.data.materials.append(data["ring_off_mat"])
        elif kind == "Led":
            setup_cycles(scene, samples=samples["sprite"], hdri=args["hdri"], transparent=True, width=frame_px, height=frame_px)
            data = parts_meta[idx]["data"]
            glow = data.get("glow")
            for on, suffix in ((False, "off"), (True, "on")):
                mat = data["on_mat"] if on else data["off_mat"]
                for ob in data["lens"]:
                    ob.data.materials.clear()
                    ob.data.materials.append(mat)
                if glow is not None:
                    glow["pf_off"] = not on
                    glow.hide_render = not on
                render_to(scene, os.path.join(out, "sprites", "%s-%s.png" % (part_id, suffix)))
            for ob in data["lens"]:
                ob.data.materials.clear()
                ob.data.materials.append(data["off_mat"])
            if glow is not None:
                is_on = bool(p.get("on", False))
                glow["pf_off"] = not is_on
                glow.hide_render = not is_on
        log("sprites for %s done (%.1fs)" % (p.get("name", part_id), time.time() - t0))

    # ---------------- separate labels overlay ----------------
    if spec.get("labels"):
        configure_asset_camera(cam, w, d, h, face_w / float(face_h), projection)
        # Labels alone on a transparent plate so the faceplate stays clean.
        set_visible(enc_objs, labels_objs, groups, visible_indices=set(), show_labels=True, show_static=False)
        setup_cycles(scene, samples=samples["faceplate"], hdri=args["hdri"], transparent=True, width=face_w, height=face_h)
        log(
            "Rendering labels overlay (%s, Cycles, %d samples, %dx%d)…"
            % (projection, samples["faceplate"], face_w, face_h)
        )
        render_to(scene, os.path.join(out, "labels.png"))
        log("labels done (%.1fs)" % (time.time() - t0))

    # ---------------- separate background plate ----------------
    if include_background:
        if floor is not None:
            set_camera_visibility([floor], True)
            apply_floor_shadow_strength(scene, floor, render_background)
        configure_asset_camera(cam, w, d, h, face_w / float(face_h), projection)
        # Hide the pedal so the plate contains only the backdrop and floor.
        for objs in [enc_objs, labels_objs, *groups.values()]:
            for ob in objs:
                ob.hide_render = True
        setup_cycles(scene, samples=samples["faceplate"], hdri=args["hdri"], transparent=False, width=face_w, height=face_h)
        log(
            "Rendering background (%s, Cycles, %d samples, %dx%d)…"
            % (projection, samples["faceplate"], face_w, face_h)
        )
        render_to(scene, os.path.join(out, "background.png"))
        for objs in [enc_objs, labels_objs, *groups.values()]:
            for ob in objs:
                ob.hide_render = False
        log("background done (%.1fs)" % (time.time() - t0))

    # ---------------- hero ----------------
    if floor is not None:
        set_camera_visibility([floor], include_background)
    setup_cycles(scene, samples=samples["hero"], hdri=args["hdri"], transparent=not include_background, width=hero_w, height=hero_h)
    configure_asset_camera(cam, w, d, h, hero_w / hero_h, projection, hero_yaw, hero_pitch)
    set_visible(enc_objs, labels_objs, groups, visible_indices=None, show_labels=True, show_static=True)
    log(
        "Rendering hero %dx%d (%s, Cycles, %d samples, %s, yaw %.0f / pitch %.0f)…"
        % (hero_w, hero_h, projection, samples["hero"], quality, hero_yaw, hero_pitch)
    )
    render_to(scene, os.path.join(out, "pedal-hero.png"))
    log("hero done — total %.1fs" % (time.time() - t0))


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        import traceback
        traceback.print_exc()
        print("PF_ERROR %s" % e, flush=True)
        sys.exit(1)
