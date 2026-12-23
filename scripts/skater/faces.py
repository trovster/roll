"""Fit the two CC0 Blender Studio Human Base Meshes v1.4.1 heads to Roll.
npm run faces -- /path/to/human_base_meshes_bundle.blend
"""
import bpy
import struct
import sys
from math import exp, copysign, hypot
from pathlib import Path
from mathutils.bvhtree import BVHTree

root = Path(__file__).resolve().parents[2]
source = Path(sys.argv[sys.argv.index('--')+1]).resolve()
bpy.ops.wm.read_factory_settings(use_empty=True)
names = ['GEO-body_female_realistic', 'GEO-body_male_realistic']
with bpy.data.libraries.load(str(source), link=False) as (library, imported):
    imported.objects = names.copy()


def smooth(a, b, x):
    t = min(1, max(0, (x-a)/(b-a)))
    return t*t*(3-2*t)


def fit(point, female):
    # Millimetres in game axes, with height measured from the eye centres.
    x, y, z = point
    u = abs(x)
    # Open the eyelids and widen the sockets together around each eyeball.
    dx = u-33
    dy = y if female else y+1.5
    orbit = smooth(31, 14, hypot(dx, dy*1.25))*smooth(97, 117, z)
    x += copysign(1, x)*.24*dx*orbit
    y += ((dy*1.26)-y)*orbit
    z += 2*orbit
    # Lift and draw back the corners of the lips, with a little cheek lift.
    mouth = (-68 if female else -72)
    smile = smooth(96, 131, z)*exp(-((y-mouth)/16)**2)*smooth(1, 26, u)*smooth(50, 26, u)
    y += (7 if female else 6)*smile + 2*exp(-((u-34)/17)**2-((y+38)/20)**2)*smooth(94, 124, z)
    # Soften the nose and draw the lips a little further apart at the corners.
    z -= (5 if female else 2.3)*exp(-(x/15)**2-((y+32)/26)**2)*smooth(136, 156, z)
    lip = exp(-((y-mouth)/14)**2)*smooth(119,145,z)*smooth(41,22,u)
    z -= 3*lip + 1.5*smile
    x *= 1 + (0.126 if female else 0.067)*lip
    if not female:
        x *= 1+.08*exp(-((y+93)/23)**2)*smooth(45,125,z)
    # Round the forehead inside the helmet. Tuck the cut neck inside the rig's
    # turning collar, leaving the jaw and the underside of the chin intact.
    neck = smooth(-61, -116, y)*smooth(114, 77, z)
    x *= 1-.46*neck
    z += neck*(38-z)*.67
    z -= 46 + smooth(-7, -110, y)*11*smooth(78, 128, z)
    y *= 1.055 if female else 1.018
    return (x, y, z)


def export(file, original, female):
    eye = 1534.4 if female else 1573.7
    data = original.data
    coords = [(v.co.x*1000, v.co.z*1000-eye, -v.co.y*1000) for v in data.vertices]
    polys = [p.vertices[:] for p in data.polygons if all(coords[i][1] > -133 for i in p.vertices)]
    used = sorted({v for p in polys for v in p})
    index = {v:i for i,v in enumerate(used)}
    mesh = bpy.data.meshes.new('Face')
    mesh.from_pydata([fit(coords[i], female) for i in used], [], [[index[i] for i in p] for p in polys])
    obj = bpy.data.objects.new('Face', mesh)
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    for kind, attr, value in [('SUBSURF','levels',1), ('DECIMATE','ratio',.41)]:
        mod = obj.modifiers.new(kind, kind)
        setattr(mod, attr, value)
        bpy.ops.object.modifier_apply(modifier=mod.name)
    # The upper lash line follows the same lid vertices in both base meshes.
    lashes = [6731,6718,6719,7283,6720,6721,6722,6723]
    surface = BVHTree.FromPolygons([v.co for v in mesh.vertices], [p.vertices[:] for p in mesh.polygons])
    marks = [fit(coords[i], female) for i in lashes]
    # Project the brows and freckles onto the finished surface.
    for x,y in [(14,18), (21,20), (31,22), (41,23), (49,21), (55,16),
                (23,-29), (29,-32), (34,-28), (40,-36), (44,-30), (51,-34)]:
        pos, _, _, _ = surface.ray_cast((x, y if female or y < 0 else y-3, 150), (0,0,-1))
        marks.append(pos)
    points = [v.co[:] for v in mesh.vertices] + marks
    pos = [round(c*20) for p in points for c in p]
    idx = [i for t in mesh.loop_triangles for i in t.vertices]
    print(original.name, len(mesh.vertices), 'vertices,', len(idx)//3, 'triangles')
    file.write(struct.pack(f'<3H{len(pos)}h{len(idx)}H', len(mesh.vertices), len(marks), len(idx), *pos, *idx))


with (root/'public/assets/models/faces.bin').open('wb') as file:
    for i, obj in enumerate(imported.objects):
        export(file, obj, i==0)
