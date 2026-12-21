"""Rebuild all transparent sprite pairs and the editable straw model.

Run in the project root with blender -b -t 4 -P tools/dolls.py.
Pass -- 0, -- 1 or -- 2 to render only one material.
"""
import os
import random
import sys
from math import sin, cos, tau, pi, exp

import bpy
from mathutils import Vector

scene = bpy.context.scene
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
scene.render.engine = 'CYCLES'
scene.cycles.samples = 48
scene.cycles.max_bounces = 3
scene.cycles.use_denoising = False
scene.render.film_transparent = True
scene.render.resolution_x = scene.render.resolution_y = 768
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'WEBP'
scene.render.image_settings.quality = 93
scene.render.image_settings.color_mode = 'RGBA'
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.world.node_tree.nodes['Background'].inputs[0].default_value = (.16, .18, .24, 1)
bpy.ops.object.camera_add(location=(0, -149, 550))
scene.camera = bpy.context.object
scene.camera.data.type = 'ORTHO'
scene.camera.data.ortho_scale = 318
scene.camera.data.clip_end = 1000


def light(pos, power, size, color):
    bpy.ops.object.light_add(type='AREA', location=pos)
    lamp = bpy.context.object
    lamp.rotation_euler = (Vector((0, -140, 0)) - lamp.location).to_track_quat('-Z', 'Y').to_euler()
    lamp.data.energy = power
    lamp.data.shape = 'DISK'
    lamp.data.size = size
    lamp.data.color = color
    return lamp.data


key = light((-215, 50, 198), 1900000, 175, (1, .86, .63))
rim = light((170, -85, -58), 2450000, 88, (1, .57, .25))
light((-145, -290, -39), 1120000, 85, (.53, .74, 1))
light((100, -240, 195), 235000, 115, (.86, .92, 1))


def material(name, color, metal=0, rough=.55):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*color, 1)
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Roughness'].default_value = rough
    return mat


def textured(horizontal, iron):
    """Stretched fibers follow the axes of the carved limbs."""
    mat = material("Patina" if iron else "Heartwood", (0, 0, 0), .83 if iron else 0)
    nodes = mat.node_tree.nodes
    link = mat.node_tree.links.new
    surface = nodes['Principled BSDF']
    coords = nodes.new("ShaderNodeTexCoord")
    stretch = nodes.new("ShaderNodeVectorMath")
    stretch.operation = 'MULTIPLY'
    scale = (.46, .38, .44) if iron else (.33, .018, .16)
    stretch.inputs[1].default_value = (scale[1], scale[0], scale[2]) if horizontal else scale
    link(coords.outputs['Object'], stretch.inputs[0])
    grain = nodes.new("ShaderNodeTexNoise")
    link(stretch.outputs[0], grain.inputs['Vector'])
    grain.inputs['Scale'].default_value = 1.0
    grain.inputs['Distortion'].default_value = .06 if iron else .29
    grain.inputs['Detail'].default_value = 3
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements.remove(ramp.color_ramp.elements[1])
    palette = (
        [(0, (.032, .044, .061)), (.38, (.085, .099, .12)), (.52, (.19, .24, .3)),
         (.64, (.27, .34, .42)), (.72, (.49, .46, .4))]
        if iron else
        [(0, (.043, .011, .006)), (.38, (.12, .029, .009)), (.46, (.32, .105, .024)),
         (.56, (.51, .193, .054)), (.62, (.23, .043, .008)), (.73, (.38, .13, .036))]
    )
    for pos, color in palette:
        stop = ramp.color_ramp.elements[0] if pos == 0 else ramp.color_ramp.elements.new(pos)
        stop.color = (*color, 1)
    link(grain.outputs['Fac'], ramp.inputs[0])
    link(ramp.outputs[0], surface.inputs['Base Color'])
    coarse = nodes.new("ShaderNodeTexNoise")
    coarse.inputs['Scale'].default_value = .19
    link(coords.outputs['Object'], coarse.inputs['Vector'])
    link(coarse.outputs['Fac'], surface.inputs['Roughness'])
    relief = nodes.new("ShaderNodeBump")
    relief.inputs['Strength'].default_value = .48
    relief.inputs['Distance'].default_value = .22 if iron else .62
    link(grain.outputs['Fac'], relief.inputs['Height'])
    link(relief.outputs['Normal'], surface.inputs['Normal'])
    return mat


def point(x, y, z):
    return Vector((x, -y, z))


def tube(coords, radii, mat, sides=7):
    """Sweep a continuous solid mesh with a transported cross section."""
    pts = [point(*p) for p in coords]
    start = len(verts)
    axis = Vector((0, 0, 1))
    for i, p in enumerate(pts):
        tangent = (pts[min(i+1, len(pts)-1)] - pts[max(0, i-1)]).normalized()
        if abs(axis.dot(tangent)) > .99:
            axis = Vector((0, 1, 0))
        across = tangent.cross(axis).normalized()
        axis = across.cross(tangent)
        r = radii[i] if isinstance(radii, list) else radii
        for j in range(sides):
            a = tau*j/sides
            verts.append(p + r*(cos(a)*axis + sin(a)*across))
            if i:
                v = start + i*sides + j
                w = start + i*sides + (j+1) % sides
                faces.append((v-sides, w-sides, w, v))
                indices.append(mat)
    faces.extend([tuple(reversed(range(start, start+sides))), tuple(range(len(verts)-sides, len(verts)))])
    indices.extend([mat, mat])


def curve(points):
    pts = [Vector(p) for p in [points[0], *points, points[-1]]]
    path = []
    for a, b, c, d in zip(pts, pts[1:], pts[2:], pts[3:]):
        for j in range(16):
            t = j/16
            path.append((2*b + (c-a)*t + (2*a-5*b+4*c-d)*t*t + (3*b-a-3*c+d)*t**3)*.5)
    return path + [pts[-1]]


def cord(points, width, loose=False):
    """Three differently shaded strands follow the loop and free tails."""
    path = curve(points)
    tangent = Vector((0, 0, 1))
    braids = [[], [], []]
    phase = 0
    for i, p in enumerate(path):
        direction = (path[min(i+1, len(path)-1)] - path[max(0, i-1)]).normalized()
        across = direction.cross(tangent).normalized()
        tangent = across.cross(direction)
        if i:
            phase += (p - path[i-1]).length * .355
        for j, braid in enumerate(braids):
            a = phase + j*tau/3
            braid.append(p + (across*cos(a) + tangent*sin(a))*width*.44)
    for j, braid in enumerate(braids):
        tube(braid, width*.65, 8+j, 8)
        if loose:
            tip = braid[-1]
            extension = (path[-1]-path[-3]).normalized()
            for k in range(4):
                fray = Vector((sin(j*3+k)*1.9, cos(j*3+k)*1.2, 0))
                tube([tip, tip+extension*1.8 + fray*.35, tip+extension*(2+k*.86)+fray],
                     [.74, .5, .13], 8+j, 5)


def straw(local, profile):
    """Dense core, visible cut stalks, a wispy outer layer and escaped ends."""
    width = max(w for _, w in profile)
    for fraction, count, thickness in [
        (.16, 7, .17), (.48, 16, .145), (.72, 23, .13),
        (.88, 45, .08), (1, 64, .047), (1.035, 52, .017),
    ]:
        for j in range(count):
            a = tau*(j + random.random()*.62)/count
            shift = random.uniform(-.14, .14)
            radius = width * thickness * random.uniform(.66, 1.15)
            coords, radii = [], []
            tilt = random.uniform(-.05, .13)
            stray = fraction > 1 and j % 3 == 0
            for k, (u, w) in enumerate(profile):
                t = k/(len(profile)-1)
                phi = a + shift*sin(t*6) + .27*t
                rho = fraction*w*(1 + tilt + random.uniform(-.055, .055))
                taper = 1
                if not k or k == len(profile)-1:
                    u += random.uniform(-4.5, 4.5)
                    if stray:
                        u += (-1 if not k else 1)*random.uniform(1, 5)
                        rho += random.uniform(1, 8)
                        taper = .26
                elif stray:
                    rho += random.uniform(-.7, 3.8)
                coords.append(local(u, rho*cos(phi), rho*sin(phi)))
                radii.append(radius*(w/width)**.62*taper)
            tube(coords, radii, random.randrange(6), 5 if fraction > 1 else 7)


def carving(local, profile, horizontal):
    """Lathed timber and forged plates with grooves near hand-tooled seams."""
    sides = 48
    start = len(verts)
    cuts = [random.uniform(0, tau) for _ in range(7)]
    ends = [(profile[0][0]-.6, profile[0][1]-.85), *profile,
            (profile[-1][0]+.6, profile[-1][1]-.85)]
    for i, (u, w) in enumerate(ends):
        for j in range(sides):
            phase = tau*j/sides
            notch = 0
            if kind == 1:
                notch = sum(exp(-200*(1-cos(phase-a-.04*sin(u*.12)))) for a in cuts)
            rho = w * (1 - .1*notch)
            if kind == 1:
                rho += random.uniform(-.39, .39)
            verts.append(point(*local(u, rho*cos(phase), rho*sin(phase))))
            if i:
                v = start+i*sides+j
                end = start+i*sides+(j+1) % sides
                faces.append((v-sides, v, end, end-sides))
                indices.append(int(horizontal))
    faces.extend([tuple(range(start, start+sides)), tuple(reversed(range(len(verts)-sides, len(verts))))])
    indices.extend([2, 2])

    def radius(u):
        for (start, a), (end, b) in zip(profile, profile[1:]):
            if start <= u <= end:
                return a+(b-a)*(u-start)/(end-start)
        return profile[-1][1]

    for k in range(11 if kind == 1 else 28):
        u = random.uniform(profile[0][0], profile[-1][0]-12)
        a = random.uniform(.4, 2.75)
        size = random.uniform(7, 32 if kind == 1 else 13)
        direction = random.choice([-.07, .08]) if kind == 2 else .002
        stroke = []
        for j in range(10):
            t = min(profile[-1][0], u+j*size/9)
            rho = radius(t)+.06
            a += direction + random.uniform(-.025, .025)
            stroke.append(local(t, rho*cos(a), rho*sin(a)))
        width = random.uniform(.15, .54) if kind == 1 else random.uniform(.055, .21)
        tube(stroke, [width*sin(pi*(i+.2)/9.5) for i in range(10)], 3 if k % 4 else 4, 5)


def bundle(origin, dx, dy, profile, bindings):
    def local(u, v, z):
        return (origin[0]+dx*u-dy*v, origin[1]+dy*u+dx*v, origin[2]+z)
    if kind == 0:
        straw(local, profile)
    else:
        carving(local, profile, dy == 0)
    for u, w in bindings:
        # Three dark loops plus a contrasting diagonal wrap, or riveted bronze bands.
        for k in range(4):
            ring = []
            for j in range(65):
                a = tau*j/64
                offset = (k-1.5)*2.05
                if kind != 2:
                    offset += (2.45 if k == 2 else .78)*sin(a+1.6*k)
                rho = w + (.73 if k == 2 and kind != 2 else 0)
                ring.append(local(u+offset, rho*cos(a), rho*sin(a)))
            tube(ring, 1.3, 6+k % 2, 8)
        if kind == 2:
            for a in (.56, 1.57, 2.58):
                tube([local(u, r*cos(a), r*sin(a)) for r in (w-.4, w+1.2, w+2.3)],
                     [1.7, 2.3, 1.4], 5, 12)


def build():
    bundle((0, 0, 0), 0, 1, [
        (4, 37), (10, 37), (23, 30), (39, 20), (44, 19), (54, 24), (69, 29),
        (84, 28), (98, 22), (106, 17), (115, 25), (136, 34), (152, 32),
        (170, 24), (175, 22),
    ], [(43, 22), (105, 21), (170, 27)])
    for s in [-1, 1]:
        bundle((0, 132, -5), s, 0, [
            (0, 15), (32, 16), (48, 19), (63, 18), (78, 15), (87, 10),
            (92, 10), (104, 16), (115, 20),
        ], [(89, 12.5)])
        bundle((s*12, 167, 0), s*.155, .988, [
            (0, 10), (11, 13), (30, 17), (46, 16), (60, 10), (65, 9),
            (74, 12), (85, 13), (98, 12), (105, 9), (110, 9), (117, 14), (129, 20),
        ], [(63, 11.5), (107, 11.5)])
    for k in range(3):
        tube([(22*cos(tau*j/60), 104+3*k+2*sin(tau*j/60), 22*sin(tau*j/60))
              for j in range(61)], 2.15, 8, 10)
    for s in [-1, 1]:
        lift = 9 if s == -1 else -2
        cord([(0, 109, 28), (s*18, 101, 33), (s*43, 84-lift, 26), (s*48, 95-lift, 24),
              (s*36, 109, 29), (s*17, 113, 35), (0, 108, 32)], 3.25)
    for k in [-1, 0, 1]:
        tube([(k*3.7+sin(tau*j/44)*1.5, 109+8*cos(tau*j/44), 32+8*sin(tau*j/44))
              for j in range(45)], 2.7, 8+(k+1) % 3, 10)


def yarn(blue, shade):
    color = (.012, .48, .59) if blue else (.57, .003, .009)
    return material('Peacock' if blue else 'Vermilion', [v*shade for v in color], .07, .41)


def make_mesh(name):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    mesh.polygons.foreach_set('material_index', indices)
    mesh.polygons.foreach_set('use_smooth', [True]*len(indices))
    verts.clear()
    faces.clear()
    indices.clear()
    return obj


args = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else ['0', '1', '2']
for kind in map(int, args):
    random.seed(8344)
    verts, faces, indices = [], [], []
    build()
    obj = make_mesh(['Rice straw', 'Carved wood', 'Iron'][kind])
    slots = obj.data.materials
    if not kind:
        for factor in [.38, .58, .74, 1, 1.22, 1.48]:
            slots.append(material('Stalk', [v*factor for v in (.54, .29, .095)], 0, .61))
    else:
        slots.append(textured(False, kind == 2))
        slots.append(textured(True, kind == 2))
        slots.append(material('Cut end', (.12, .04, .015)))
        slots.append(material('Crack', (.032, .006, .003)))
        slots.append(material('Glint', (.62, .39, .14)))
        slots.append(material('Rivet', (.69, .48, .20), .72, .29))
    slots.append(material('Band', (.26, .11, .023), .74) if kind == 2 else material('Twine', (.026, .009, .004)))
    slots.append(material('Band', (.49, .25, .07), .74) if kind == 2 else material('Twine', (.087, .034, .009)))
    for value in (1, .62, .83):
        slots.append(yarn(False, value))
    # The two loose ends share the body camera. Keep each as a distinct
    # object so the game can swing it independently from the tied knot.
    tails = {}
    if kind == 0:
        for name, s, lift in [('left', -1, 9), ('right', 1, -2)]:
            cord([(s*3, 110, 31), (s*22, 126, 44), (s*52, 166+lift, 32),
                  (s*61, 200, 20), (s*73, 232+lift, 27), (s*91, 251+lift*2, 36)],
                 2.55, loose=True)
            tail = make_mesh('Cord ' + name)
            for mat in slots:
                tail.data.materials.append(mat)
            tails[name] = tail
    for side in ['red', 'blue']:
        blue = side == 'blue'
        key.color = (.67, .86, 1) if blue else (1, .86, .63)
        rim.color = (.36, .89, 1) if blue else (1, .57, .25)
        if blue:
            for i, value in enumerate((1, .62, .83)):
                slots[8+i] = yarn(True, value)
                for tail in tails.values():
                    tail.data.materials[8+i] = slots[8+i]
        if not kind and not blue:
            bpy.context.preferences.filepaths.save_version = 0
            scene.render.filepath = '//renders/StrawDoll-'
            for area in bpy.context.screen.areas:
                if area.type == 'VIEW_3D':
                    viewport = area.spaces.active
                    viewport.region_3d.view_perspective = 'CAMERA'
                    viewport.overlay.show_overlays = False
            bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('reference/StrawDoll.blend'),
                                        relative_remap=False, compress=True)
        scene.render.filepath = os.path.abspath(f'public/{side}{kind}.webp')
        # The .blend file opens with the complete doll. Export the layers
        # separately, hiding the other objects only from the camera.
        for tail in tails.values():
            tail.visible_camera = False
        bpy.ops.render.render(write_still=True)
        obj.visible_camera = False
        for name, tail in tails.items():
            tail.visible_camera = True
            scene.render.filepath = os.path.abspath(f'public/cord-{side}-{name}.webp')
            bpy.ops.render.render(write_still=True)
            tail.visible_camera = False
        obj.visible_camera = True
    for item in [obj, *tails.values()]:
        bpy.data.objects.remove(item, do_unlink=True)
