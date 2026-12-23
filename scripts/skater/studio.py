"""Import the rigged game models and photograph the wardrobe with Cycles."""
import bpy
import sys
from pathlib import Path
from math import radians
from mathutils import Vector

folder = Path(__file__).resolve().parents[2]/'models'
preview = '--preview' in sys.argv
selected = set(sys.argv[sys.argv.index('--')+1:]) if '--' in sys.argv and not preview else set()
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 4 if preview else 20
scene.cycles.max_bounces = 4
scene.cycles.use_denoising = True
scene.render.resolution_percentage = 55 if preview else 100
scene.render.image_settings.file_format = 'PNG'
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.world = bpy.data.worlds.new('Soft grey')
scene.world.color = (.42,.48,.59)
bpy.context.preferences.filepaths.save_version = 0

def aim(obj, target):
    obj.rotation_euler = (Vector(target)-obj.location).to_track_quat('-Z', 'Y').to_euler()


def light(name, xyz, power, width, colour):
    bpy.ops.object.light_add(type='AREA', location=xyz)
    obj = bpy.context.object
    obj.name = name
    obj.data.shape = 'DISK'
    obj.data.energy, obj.data.size, obj.data.color = power, width, colour
    aim(obj, (0, 0, 1.1))


bpy.ops.object.camera_add()
scene.camera = camera = bpy.context.object
camera.data.type = 'ORTHO'
light('Warm key', (-3,-4,5), 440, 3.6, (1,.86,.74))
light('Softbox', (3,-2,3), 195, 3, (.79,.89,1))
light('Edge', (1.4,2,4), 490, 2.2, (.8,.94,1))
bpy.ops.mesh.primitive_plane_add(size=300)
floor = bpy.context.object
floor.name = 'Cyclorama'
floor.data.materials.append(bpy.data.materials.new('Cloud blue'))
floor.active_material.diffuse_color = (.49,.63,.73,1)

looks = {}
for file in sorted(folder.glob('*-*-*.glb')):
    outfit, body, style = file.stem.split('-', 2)
    bpy.ops.import_scene.gltf(filepath=str(file), import_shading='NORMALS')
    group = bpy.data.objects[file.stem]
    looks[outfit,body] = group
    rig = next(o for o in group.children if o.type=='ARMATURE')
    assert len(rig.data.bones) == 24
    assert len([o for o in rig.children if 'wheel' in o.name]) == 8
    rig.name = file.stem+' rig'
    body_mesh = next(o for o in rig.children if o.modifiers)
    assert 1.68 < body_mesh.dimensions.z < 1.96
    body_mesh.name = file.stem+' skater'
    rig.data.display_type = 'STICK'


def pose(lineup, space, width, height, frame, target, pitch):
    for look in looks.values():
        for obj in [look, *look.children_recursive]:
            obj.hide_render = obj.hide_viewport = True
    for i,(outfit, body, angle) in enumerate(lineup):
        look = looks[outfit,body]
        for obj in [look,*look.children_recursive]:
            obj.hide_render = obj.hide_viewport = False
        look.location.x = space*(i-(len(lineup)-1)/2)
        look.rotation_mode = 'XYZ'
        look.rotation_euler.z = radians(angle)
    camera.location = (0,-8,target+pitch)
    aim(camera,(0,0,target))
    camera.data.ortho_scale = frame
    scene.render.resolution_x, scene.render.resolution_y = width,height


def render(name):
    if selected and name not in selected:
        return
    scene.render.filepath = str(folder/(name+'.png'))
    bpy.ops.render.render(write_still=True)


# Show both fitted faces at eye level.
if not preview:
    pose([('training','woman',22), ('street','man',-17)], .395, 2240, 1240, .794, 1.63, .52)
    looks['training','woman'].location.z = .042
    looks['street','man'].location.z = -.042
    render('faces')
    for look in looks.values():
        look.location.z = 0

styles = ['street','derby','winter','training']
for body in ['woman','man']:
    pose([(style,body,angle) for style,angle in zip(styles,[-32,52,-54,38])], .446, 2720, 910, 1.8,
         1.58 if body=='woman' else 1.655, 2)
    render('helmets-'+body)
    if preview:
        break

for body in ['woman','man']:
    for line in [['training','street','derby'], ['neon','summer','winter'], ['business','disco','raincoat']]:
        pose([(outfit,body,angle) for outfit,angle in zip(line,[-25,18,34])],.74,1680,1540,2.31,.944,.94)
        render(line[0]+'-'+body)
        if preview:
            break
    if preview:
        break

if not preview:
    pose([('street','woman',-62), ('neon','man',42)],.592,2048,1040,1.24,.218,2.4)
    render('skates')
    # A single editable scene with each look on its own armature.
    line = ['training','street','derby','neon','summer','winter','business','disco','raincoat']
    pose([(outfit,'woman' if i%2==0 else 'man',-22 if i%2==0 else 24)
          for i,outfit in enumerate(line)], .7, 3840, 1320, 6.48, .945, .8)
    render('wardrobe')
    for i, outfit in enumerate(line):
        other = looks[outfit,'man' if i%2==0 else 'woman']
        other.location = ((i-4)*.7, 2.5, 0)
        for obj in [other,*other.children_recursive]:
            obj.hide_viewport = False
    bpy.ops.object.select_all(action='DESELECT')
    bpy.ops.wm.save_as_mainfile(filepath=str(folder/'Roll.blend'),compress=True)
