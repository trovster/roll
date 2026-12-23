"""Build the four shells in Blender. Run from the repo root with npm run helmets.
Millimetres relative to the brow, Y up and Z forward in the game.
"""
import bpy
import bmesh
import struct
from math import pi, sin, cos, tau, radians, copysign
from mathutils import Vector
from pathlib import Path

bpy.ops.wm.read_factory_settings(use_empty=True)
root = Path(__file__).resolve().parents[2]
parts = []
palette = ['Shell', 'Shadow', 'Foam', 'Rubber', 'Pearl', 'Alloy']
for label, rgb in zip(palette, [(0.05, .45, .65), (.02, .23, .4), (.017, .022, .035),
                                (.055, .067, .09), (.91, .92, .86), (.45, .52, .61)]):
    material = bpy.data.materials.new(label)
    material.diffuse_color = (*rgb, 1)
    if material.node_tree is None:
        material.use_nodes = True
    inputs = material.node_tree.nodes['Principled BSDF'].inputs
    inputs['Base Color'].default_value = material.diffuse_color
    inputs['Roughness'].default_value = .3 if label in ('Shell','Alloy') else .67
    inputs['Metallic'].default_value = .65 if label == 'Alloy' else 0


def mesh(name, mat, verts, faces):
    data = bpy.data.meshes.new(name)
    data.from_pydata([(x, -z, y) for x, y, z in verts], [], faces)
    bm = bmesh.new()
    bm.from_mesh(data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(data)
    bm.free()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    if mat is not None:
        data.materials.append(bpy.data.materials[palette[mat]])
        parts.append((mat, obj))
    return obj


def loft(name, mat, rings):
    n = len(rings[0])
    faces = [(i+j, i+(j+1) % n, i+n+(j+1) % n, i+n+j)
             for i in range(0, (len(rings)-1)*n, n) for j in range(n)]
    faces.extend([list(range(n)), list(range((len(rings)-1)*n, len(rings)*n))])
    return mesh(name, mat, sum(rings, []), faces)


def apply(obj, mod):
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def bevel(obj, width, angle=32):
    mod = obj.modifiers.new('Edge radius', 'BEVEL')
    mod.width, mod.segments, mod.angle_limit = width, 2, radians(angle)
    apply(obj, mod)


def cut(obj, tools):
    bpy.ops.object.select_all(action='DESELECT')
    for cutter in tools:
        cutter.select_set(True)
    bpy.context.view_layer.objects.active = tools[0]
    if len(tools) > 1:
        bpy.ops.object.join()
    mod = obj.modifiers.new('Intake apertures', 'BOOLEAN')
    mod.use_self = True
    mod.operation, mod.solver, mod.object = 'DIFFERENCE', 'EXACT', tools[0]
    apply(obj, mod)
    bpy.data.objects.remove(tools[0], do_unlink=True)


def power(x, p):
    return copysign(abs(x)**p, x)


def ease(x):
    t = min(1, max(0, x))
    return t*t*(3-2*t)


def vent(origin, normal, w, h, depth=75, tilt=0, squareness=.76, mat=None):
    axis = Vector(normal).normalized()
    up = Vector((0, 1, 0)) if abs(axis.y) < .96 else Vector((0, 0, -1))
    right = up.cross(axis).normalized()
    up = axis.cross(right)
    u = right*cos(tilt)+up*sin(tilt)
    v = up*cos(tilt)-right*sin(tilt)
    return loft('Port', mat, [[Vector(origin)+axis*d+u*w*power(cos(tau*i/16), squareness)
                               + v*h*power(sin(tau*i/16), squareness) for i in range(16)]
                              for d in [-depth, depth]])


def dome(style):
    full = style == 'full-face'
    trail = style == 'mountain'
    road = style == 'road'
    casual = style == 'urban'

    def point(a, t, inset=0, dy=0):
        c, s = cos(a), sin(a)
        if full:
            low = -87 + 119*ease((c-.22)/.43) + 42*ease((-c-.3)/.7)
        elif trail:
            low = 26 - 67*ease((.53-c)/1.1)
        elif road:
            low = 31 - 30*ease((.65-c)/1.5)
        else:
            low = 25 + 7*c - 31*ease((.08-c)/1.04) - 6*ease((c-.6)/.4)
        rx, rz, height = (114, 135, 149) if full else (110, 137, 142) if trail else (105, 146, 136) if road else (104, 122, 135)
        f = sin(t*pi/2)
        if full:
            # The side of the shell is almost vertical below the brow.
            y = low+(height-low)*f
            k = (1-ease((y-10)/(height-10)))**.25 if y>10 else 1-.07*((y-10)/100)**2
        else:
            y = low+(height-low)*f
            k = cos(t*pi/2)**(.85 if casual else .94)
        tail = max(0, -c)**4*(1-f)**1.4
        z = -5 + ((rz-inset)*c-(24 if road else 14 if trail else 0)*tail)*k
        return ((rx-inset)*s*k, y-inset*f+dy, z)

    angles = [i*tau/64 for i in range(64)]
    def ring(t, *args):
        return [point(a, t, *args) for a in angles]

    # The rim folds under. A second closed dome is visible through the vents.
    # Close the shell up inside the crown, clear of the full-face eye port.
    cap = [[(x*.58, 62, z*.58) for x, _, z in ring(0)], ring(0, 14, 5)]
    shell = loft('Crown', 0, cap + [ring(0, 2, -1), ring(0), ring(.012, -.6)]
                 + [ring(i/16) for i in range(1, 16)] + [ring(.995)])
    loft('EPS liner', 2, [[(x*.56, 56, z*.56) for x, _, z in ring(0)], ring(0, 13, -7), ring(0, 4, -7), ring(0, 1, -5),
                          ring(0, 1, -1), ring(.025, 7)]
         + [ring(i/11, 8 if casual else 11) for i in range(1, 11)] + [ring(.99, 10)])
    tools = []
    if casual:
        for side in [1, -1]:
            for a, t in [(.44, .27), (1.22, .23), (2.35, .34), (2.8, .23), (.62, .66), (2.52, .66)]:
                p = point(side*a, t)
                tools.append(vent(p, (p[0], p[1]*.8, p[2]), 7, 8.5, 30, squareness=1))
            vent(point(side*1.32, .06), (side, 0, .24), 4, 4, 2, mat=5)
    else:
        for s in [1, -1]:
            if road:
                # Long splayed cooling channels running from brow to tail.
                for x, w, z, h in [(19, 10, 19, 108), (51, 11, 12, 98), (78, 9, 0, 74)]:
                    tools.append(vent((s*x, 116, z), (s*x/480, 1, .02), w, h, 107, s*.065, .86))
                tools.append(vent((s*94, 43, -16), (s, .2, 0), 69, 10, 38, -s*.09))
                tools.append(vent((s*30, 43, -128), (s*.24, .3, -1), 12, 15, 38, s*.3))
            else:
                for a, t, w, h, tilt in [(0.34, .49, 10, 34, -.22), (2.67, .56, 12, 36, .32),
                                          (2.53, .24, 18, 9, -.27), (1.87, .46, 31, 10, -.25)]:
                    p = point(s*a, t)
                    tools.append(vent(p, (p[0], p[1]*.84, p[2]), w, h, 38, s*tilt, .55))
        if trail:
            tools.append(vent((0, 143, -7), (0, 1, 0), 10, 43, 38))
    cut(shell, tools)
    assert max(v.co.z for v in shell.data.vertices) <= 150, 'Vent tool left in crown'
    bevel(shell, 1.35, 42)
    if full or trail:
        peak(full)
    if full:
        chin()


def peak(full):
    def rim(t, u, lower):
        a = u*1.53
        d = 65 if full else 47
        return ((112+6*t)*sin(a), 39+17*cos(a)+t*(9*cos(a)-17)-5*lower+5*cos(a*3),
                (131+d*t)*cos(a)+4-29*t*abs(sin(a))**4)
    visor = loft('Peak', 0 if full else 1, [[rim(t, i/24, b) for t,b in [(0,0),(1,0),(1,1),(0,1)]]
                                            for i in range(-24,25)])
    bevel(visor, 2)
    for s in (1, -1):
        vent((s*115, 31, 8), (s, 0, 0), 11, 11, 4, mat=2)
        vent((s*119, 31, 8), (s, 0, 0), 6, 6, 2, mat=5)
        vent((s*121, 31, 8), (s, 0, 0), 3, 3, 1, mat=2)


def chin():
    # The lips are 85 mm below the brow and the chin is 145 mm below it.
    # Sweep down from the ear panels to cover the jaw, clear of the mouth.
    def at(a, t, inset=0):
        c, s = cos(a), sin(a)
        nose = max(c, 0)**7
        y = -110+22*(1-c)-45*ease(c)+t*(56-19*c+13*nose+32*(1-c)**3)
        return ((111-15*c-inset-8*(1-t))*s, y, (139+10*nose-inset+8*t)*c)
    def panel(name, mat, profile):
        return loft(name, mat, [[at(i/20,t,d) for t,d in profile] for i in range(-35,36)])
    bar = panel('Chin bar', 0, [(0,3), (.08,0), (.92,0), (1,3), (1,15), (0,15)])
    cut(bar, [vent((s*73, -112, 94), (s*.8, 0, .61), 20, 6.5, 25, s*.52, .54)
              for s in (1,-1)])
    bevel(bar, 1.8)
    panel('Chin trim', 2, [(-.09,4),(.02,0),(.11,0),(.08,15),(-.09,15)])
    panel('Lip', 2, [(.92,-1),(1.04,1),(1.04,16),(.91,16)])
    panel('Stripe', 4, [(.17,-1),(.26,-1),(.26,2),(.17,2)])
    for s in (1, -1):
        vent((s*109,-29,-18), (s,0,0), 25, 38, 5, s*.23, .55, 1)
        for i in range(3):
            vent((s*113,-18-i*11,-17), (s,0,0), 14, 3, 3, s*.24, .65, 2)
    vent((0,-130,149), (0,-.16,1), 23, 16, 6, squareness=.58, mat=2)
    for x in [-12, 0, 12]:
        vent((x,-130,155), (0,-.16,1), 2, 11, 2, -.2, .5, 3)


def export(file, obj, mat):
    # Split the hard edges before Three computes the smooth vertex normals.
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=.08)
    bmesh.ops.split_edges(bm, edges=[e for e in bm.edges if e.calc_face_angle(0) > radians(36)])
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.to_mesh(obj.data)
    bm.free()
    data = obj.data
    data.update()
    for poly in data.polygons:
        poly.use_smooth = True
    pos = [round(10*c) for v in data.vertices for c in (v.co.x, v.co.z, -v.co.y)]
    idx = [i for tri in data.loop_triangles for i in tri.vertices]
    file.write(struct.pack(f'<3H{len(pos)}h{len(idx)}H', mat, len(data.vertices), len(idx), *pos, *idx))


with (root/'public/assets/models/helmets.bin').open('wb') as file:
    for i, style in enumerate(['urban', 'full-face', 'mountain', 'road']):
        parts.clear()
        dome(style)
        file.write(struct.pack('<H', len(parts)))
        for mat, obj in parts:
            export(file, obj, mat)
            obj.name = style+' '+obj.name
            obj.location.x = (i-1.5)*300
        print(style, sum(len(o.data.polygons) for _, o in parts), 'triangles')

# Preserve the separate hard-surface parts for editing at real scale.
output = root/'models'
output.mkdir(exist_ok=True)
for obj in bpy.context.scene.objects:
    obj.scale *= .001
    obj.location *= .001
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(output/'Helmets.blend'), compress=True)
