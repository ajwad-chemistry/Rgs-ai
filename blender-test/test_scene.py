"""Phase 2 Blender verification scene: simple car + wet night road prop.

Run: blender -b --factory-startup --python blender-test/test_scene.py
Uses Cycles CPU so it works without a GPU.
"""
import math
import os
import bpy
from mathutils import Vector

OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), "street-rush-blender-test.png"))

# ---------------------------------------------------------------------------
# Scene setup
# ---------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 24
scene.cycles.use_denoising = True
scene.cycles.denoiser = "OPENIMAGEDENOISE"
scene.render.resolution_x = 960
scene.render.resolution_y = 540
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.filepath = OUT
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
scene.view_settings.exposure = 0.45

world = bpy.data.worlds.new("NightWorld")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes.get("Background")
bg.inputs["Color"].default_value = (0.012, 0.020, 0.045, 1.0)
bg.inputs["Strength"].default_value = 0.45


def pbr(name, color, roughness=0.5, metallic=0.0, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_noise_bump(mat, scale=18.0, strength=0.08, rough_vary=False):
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tex = nt.nodes.new("ShaderNodeTexNoise")
    tex.inputs["Scale"].default_value = scale
    tex.inputs["Detail"].default_value = 4.0
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = strength
    bump.inputs["Distance"].default_value = 0.02
    nt.links.new(tex.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    if rough_vary:
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.25
        ramp.color_ramp.elements[0].color = (0.12, 0.12, 0.12, 1)
        ramp.color_ramp.elements[1].position = 0.75
        ramp.color_ramp.elements[1].color = (0.38, 0.38, 0.38, 1)
        nt.links.new(tex.outputs["Fac"], ramp.inputs["Fac"])
        nt.links.new(ramp.outputs["Color"], bsdf.inputs["Roughness"])


def cube(name, loc, scale, mat, bevel=0.0, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.scale = scale
    if mat:
        o.data.materials.append(mat)
    if bevel > 0:
        mod = o.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
    return o


def cylinder(name, loc, radius, depth, mat, rot=(0, 0, 0), verts=32):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    if mat:
        o.data.materials.append(mat)
    return o


# ---------------------------------------------------------------------------
# Materials
# ---------------------------------------------------------------------------
asphalt = pbr("WetAsphalt", (0.025, 0.028, 0.034), roughness=0.22, metallic=0.05)
add_noise_bump(asphalt, scale=35.0, strength=0.12, rough_vary=True)
paint = pbr("CarPaint", (0.55, 0.06, 0.09), roughness=0.14, metallic=0.65)
glass = pbr("Glass", (0.02, 0.04, 0.06), roughness=0.06, metallic=0.1)
rubber = pbr("Rubber", (0.018, 0.018, 0.02), roughness=0.78)
alloy = pbr("Alloy", (0.55, 0.58, 0.62), roughness=0.25, metallic=0.9)
trim = pbr("Trim", (0.03, 0.035, 0.04), roughness=0.3, metallic=0.4)
marking = pbr("RoadMark", (0.75, 0.72, 0.62), roughness=0.55)
curb = pbr("Curb", (0.22, 0.23, 0.25), roughness=0.72)
headlight = pbr("Headlight", (1, 1, 1), emission=(0.85, 0.93, 1.0), emission_strength=14)
taillight = pbr("Taillight", (1, 0, 0), emission=(1.0, 0.05, 0.03), emission_strength=9)
lamp_glow = pbr("LampGlow", (1, 0.85, 0.6), emission=(1.0, 0.76, 0.45), emission_strength=18)
neon = pbr("NeonSign", (0, 1, 1), emission=(0.05, 0.85, 1.0), emission_strength=10)

# ---------------------------------------------------------------------------
# Road + sidewalk + lane markings
# ---------------------------------------------------------------------------
cube("Road", (0, 0, -0.05), (14, 40, 0.1), asphalt)
cube("SidewalkL", (-8.4, 0, 0.10), (2.8, 40, 0.3), curb)
cube("SidewalkR", (8.4, 0, 0.10), (2.8, 40, 0.3), curb)
for i in range(-9, 10):
    cube(f"Dash{i}", (0, i * 2.2, 0.002), (0.14, 1.1, 0.004), marking)
for side in (-6.6, 6.6):
    cube(f"Edge_{side}", (side, 0, 0.002), (0.10, 40, 0.004), marking)

# Puddle patch (very smooth dark reflective surface)
puddle = pbr("Puddle", (0.012, 0.016, 0.022), roughness=0.015, metallic=0.15)
bpy.ops.mesh.primitive_circle_add(vertices=48, radius=1.6, location=(-2.6, 1.4, 0.003))
pd = bpy.context.object
pd.name = "Puddle"
pd.scale = (1.4, 0.7, 1)
pd.data.materials.append(puddle)

# ---------------------------------------------------------------------------
# Simple sporty car (4.4 m long, 1.9 m wide)
# ---------------------------------------------------------------------------
car = bpy.data.collections.new("Car")
scene.collection.children.link(car)


def in_car(o):
    for c in list(o.users_collection):
        c.objects.unlink(o)
    car.objects.link(o)
    return o


in_car(cube("Chassis", (0, 0, 0.48), (1.86, 4.35, 0.56), paint, bevel=0.12))
in_car(cube("Hood", (0, 1.30, 0.72), (1.78, 1.45, 0.16), paint, bevel=0.07))
in_car(cube("Cabin", (0, -0.28, 1.00), (1.58, 1.85, 0.56), glass, bevel=0.14))
in_car(cube("Roof", (0, -0.35, 1.29), (1.44, 1.35, 0.06), paint, bevel=0.03))
in_car(cube("Grille", (0, 2.17, 0.42), (1.10, 0.06, 0.24), trim, bevel=0.02))
in_car(cube("Spoiler", (0, -2.02, 0.92), (1.70, 0.28, 0.06), trim, bevel=0.02))
in_car(cube("Diffuser", (0, -2.16, 0.30), (1.60, 0.10, 0.20), trim))
for side in (-1, 1):
    in_car(cube(f"Headlight_{side}", (side * 0.62, 2.16, 0.62), (0.42, 0.06, 0.14), headlight, bevel=0.02))
    in_car(cube(f"Taillight_{side}", (side * 0.62, -2.16, 0.64), (0.48, 0.06, 0.12), taillight, bevel=0.02))
    in_car(cube(f"Mirror_{side}", (side * 1.00, 0.55, 0.98), (0.22, 0.12, 0.10), paint, bevel=0.02))
    in_car(cube(f"SideSkirt_{side}", (side * 0.94, 0, 0.26), (0.08, 3.10, 0.10), trim))
    for wy in (1.38, -1.38):
        wheel = in_car(cylinder(f"Tire_{side}_{wy}", (side * 0.92, wy, 0.34), 0.34, 0.24, rubber, rot=(0, math.pi / 2, 0)))
        rim = in_car(cylinder(f"Rim_{side}_{wy}", (side * 1.045, wy, 0.34), 0.22, 0.02, alloy, rot=(0, math.pi / 2, 0)))
        rim.scale = (1, 1, 1)

# ---------------------------------------------------------------------------
# Street lamp + neon backdrop sign + lighting
# ---------------------------------------------------------------------------
pole = pbr("Pole", (0.08, 0.09, 0.11), roughness=0.45, metallic=0.7)
cylinder("LampPole", (-7.6, 3.5, 2.7), 0.08, 5.4, pole)
cube("LampArm", (-6.9, 3.5, 5.35), (1.5, 0.10, 0.10), pole)
cube("LampHead", (-6.2, 3.5, 5.26), (0.55, 0.28, 0.08), lamp_glow)

cube("NeonBoard", (7.4, -2.0, 3.4), (0.12, 3.2, 1.0), trim)
cube("NeonStrip", (7.30, -2.0, 3.4), (0.04, 2.9, 0.72), neon)


def light(name, ltype, loc, energy, color, size=1.0, target=None):
    data = bpy.data.lights.new(name, type=ltype)
    data.energy = energy
    data.color = color
    if ltype == "AREA":
        data.size = size
    elif ltype == "SPOT":
        data.spot_size = math.radians(70)
        data.spot_blend = 0.35
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    obj.location = loc
    if target is not None:
        direction = Vector(target) - Vector(loc)
        obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    return obj


light("StreetLamp", "SPOT", (-6.2, 3.5, 5.2), 1400, (1.0, 0.78, 0.52), target=(-1.0, 1.5, 0))
light("NeonFill", "AREA", (7.0, -1.5, 3.2), 600, (0.12, 0.75, 1.0), size=3.0, target=(0, 0, 0.6))
light("CoolRim", "AREA", (2.0, -7.0, 4.5), 450, (0.35, 0.55, 1.0), size=4.0, target=(0, 0, 0.7))
light("HeadlightBeamL", "SPOT", (0.62, 2.2, 0.62), 900, (0.85, 0.93, 1.0), target=(0.62, 10, 0))
light("HeadlightBeamR", "SPOT", (-0.62, 2.2, 0.62), 900, (0.85, 0.93, 1.0), target=(-0.62, 10, 0))

# ---------------------------------------------------------------------------
# Camera
# ---------------------------------------------------------------------------
cam_data = bpy.data.cameras.new("TestCam")
cam_data.lens = 32
cam_data.dof.use_dof = True
cam_data.dof.focus_distance = 10.0
cam_data.dof.aperture_fstop = 8.0
cam = bpy.data.objects.new("TestCam", cam_data)
scene.collection.objects.link(cam)
cam.location = (8.2, 11.0, 3.8)
cam.rotation_euler = (Vector((0, 0.4, 1.2)) - cam.location).to_track_quat("-Z", "Y").to_euler()
scene.camera = cam

scene.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print("RENDERED:", OUT)
