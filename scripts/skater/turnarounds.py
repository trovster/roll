"""Save isolated helmet GLBs and matching reference views for multi-image modelling."""
from pathlib import Path
from math import radians
import bpy
from mathutils import Vector

out = Path(__file__).resolve().parents[2]/'models'
views = out/'views'
views.mkdir(exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=str(out/'Roll.blend'))
scene = bpy.context.scene
scene.render.film_transparent = True
scene.render.resolution_percentage = 100
scene.render.resolution_x = scene.render.resolution_y = 896
scene.cycles.samples = 10
scene.cycles.max_bounces = 3
scene.camera.location = (0, -8, 1.58)
scene.camera.rotation_euler = (Vector((0, 0, .94))-scene.camera.location).to_track_quat('-Z', 'Y').to_euler()
for obj in scene.objects:
    if obj.type in ('EMPTY', 'MESH', 'ARMATURE'):
        obj.hide_render = True


def photograph(group, name):
    folder = views/name
    folder.mkdir(exist_ok=True)
    for obj in [group, *group.children_recursive]:
        obj.hide_render = obj.hide_viewport = False
    group.rotation_mode = 'XYZ'
    for view, angle in [('front', 0), ('side', 90), ('back', 180), ('three-quarter', -45)]:
        group.rotation_euler.z = radians(angle)
        scene.render.filepath = str(folder/(view+'.png'))
        bpy.ops.render.render(write_still=True)
    for obj in [group, *group.children_recursive]:
        obj.hide_render = True


scene.camera.data.ortho_scale = 2.06
for name in ['training-woman-road', 'street-man-urban']:
    skater = bpy.data.objects[name]
    skater.location = (0, 0, 0)
    photograph(skater, name)

with bpy.data.libraries.load(str(out/'Helmets.blend')) as (source, target):
    target.objects = source.objects
scene.camera.data.ortho_scale = .435
scene.camera.location = (0, -8, 3.2)
scene.camera.rotation_euler = (Vector((0, 0, 1.27))-scene.camera.location).to_track_quat('-Z', 'Y').to_euler()
colours = {'urban': (.043,.058,.089), 'full-face': (.8,.064,.026),
           'mountain': (.012,.46,.436), 'road': (.92,.91,.87)}
for name, rgb in colours.items():
    group = bpy.data.objects.new(name, None)
    scene.collection.objects.link(group)
    bpy.ops.object.select_all(action='DESELECT')
    for obj in target.objects:
        if not obj.name.startswith(name+' '):
            continue
        scene.collection.objects.link(obj)
        obj.parent = group
        obj.location.x = 0
        material = obj.active_material
        if material.name.startswith(('Shell', 'Shadow')):
            paint = material.copy()
            k = .53 if material.name.startswith('Shadow') else 1
            paint.diffuse_color = (*(v*k for v in rgb), 1)
            inputs = paint.node_tree.nodes['Principled BSDF'].inputs
            inputs['Base Color'].default_value = paint.diffuse_color
            inputs['Roughness'].default_value = .33
            obj.active_material = paint
        obj.select_set(True)
    group.select_set(True)
    bpy.context.view_layer.objects.active = group
    bpy.ops.export_scene.gltf(filepath=str(out/(name+'.glb')), use_selection=True, export_format='GLB')
    group.location.z = 1.23 if name=='full-face' else 1.21
    photograph(group, name)
