"""Rebuild all transparent sprite pairs and the editable straw model.

Run in the project root with blender -b -t 4 -P tools/dolls.py.
Pass -- 0, -- 1 or -- 2 to render only one material.
"""
import os
import random
import sys
from math import sin, cos, tau

import bpy
from mathutils import Vector

scene = bpy.context.scene
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
scene.render.engine = 'CYCLES'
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
    scale = (.065, 1.21, .38) if iron else (.33, .018, .16)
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
        [(0, (.007, .009, .018)), (.38, (.023, .029, .047)), (.52, (.04, .05, .078)),
         (.64, (.058, .077, .108)), (.78, (.10, .13, .18))]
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
    if iron:
        # Satin highlights on broad flats with finer brushed detail over them.
        satin = nodes.new('ShaderNodeMapRange')
        satin.inputs['To Min'].default_value = .18
        satin.inputs['To Max'].default_value = .32
        coarse.inputs['Scale'].default_value = .045
        link(coarse.outputs['Fac'], satin.inputs['Value'])
        link(satin.outputs['Result'], surface.inputs['Roughness'])
    else:
        link(coarse.outputs['Fac'], surface.inputs['Roughness'])
    relief = nodes.new("ShaderNodeBump")
    relief.inputs['Strength'].default_value = .23 if iron else .48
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


def section(w, h, bevel):
    """A flat face, a cut corner and a narrower lip to catch the rim light."""
    b = min(bevel, w*.58, h*.72)
    quarter = [(w, h-b*1.35), (w-b*.78, h-b*.13), (w-b, h)]
    return [*quarter, *((-v, z) for v, z in reversed(quarter)),
            *((-v, -z) for v, z in quarter), *((v, -z) for v, z in reversed(quarter))]


def slab(local, rings, bevel, mat, edge, end):
    start = len(verts)
    for i, (u, w, h) in enumerate(rings):
        contour = section(w, h, bevel)
        n = len(contour)
        for j, (v, z) in enumerate(contour):
            verts.append(point(*local(u, v, z)))
            if i:
                a = start+i*n+j
                b = start+i*n+(j+1) % n
                faces.append((a-n, a, b, b-n))
                indices.append(edge if j in (1, 3) else mat)
    faces.extend([tuple(range(start, start+n)), tuple(reversed(range(len(verts)-n, len(verts))))])
    indices.extend([end]*2)


def rivet(local, u, v, z, size):
    """Black washer behind a hammered hexagonal bronze head."""
    for heights, radii, idx, n in [
        ((-.6, .4), (1.35, 1.22), 3, 12),
        ((0, 1.1, 1.7), (1, 1, .67), 5, 6),
    ]:
        tube([local(u, v, z+t) for t in heights], [size*r for r in radii], idx, n)


def carved_part(local, profile, depth, bevel, horizontal=False):
    """Chamfered blocks with cut ends and fine incisions following the grain."""
    mat = int(horizontal)
    bevel *= 1.24 if kind == 1 else 1
    a, w0 = profile[0]
    b, w1 = profile[-1]
    cap = min(2.3, depth*.2)
    slab(local, [(a-cap, w0-cap, depth-cap), *((u, w, depth) for u, w in profile),
                 (b+cap, w1-cap, depth-cap)], bevel, mat, 11 if kind == 2 else mat, 2)
    span = min(w for u, w in profile) - bevel - 1
    # On wood these are knife splits with one pale sliver of exposed grain.
    # On metal they are fine diagonal scuffs against the blackened face.
    for _ in range(max(2, int((b-a)*span/(60 if kind == 1 else 115)))):
        u = random.uniform(a, b-5)
        length = min(b-u, random.uniform(7, 24 if kind == 1 else 12))
        width = random.uniform(.18, .54) if kind == 1 else random.uniform(.055, .14)
        delta = random.uniform(-1, 1) if kind == 1 else random.choice((-1, 1))*length*.78
        v = random.uniform(-span+max(-delta, 0), span-max(0, delta))
        line = [(u+t*length, v+t*delta+random.uniform(-.38, .38)) for t in (0, .3, .44, .8, 1)]
        for offset, shade in [(0, 3), (width, 4)]:
            tube([local(x, y+offset, depth+.035) for x, y in line],
                 [.04, width, width*.8, width*.5, .025], shade, 4)


def binding(local, u, w, h):
    if kind == 2:
        # A single squared cuff with polished borders and a row of fasteners.
        slab(local, [(u+t, w+d, h+d) for t, d in [
            (-4.7, -.8), (-4, .5), (-3, .5), (-2.4, -.1),
            (2.4, -.1), (3, .5), (4, .5), (4.7, -.8),
        ]], w*.29, 6, 7, 6)
        for s in (-1, 0, 1):
            rivet(local, u, s*w*.55, h, 1.86)
    else:
        for k in range(4):
            raise_by = 1.5 if k == 2 else 0
            contour = section(w+raise_by, h+raise_by, w*.25)
            ring = [local(u+(k-1.5)*2.15 + (.22 if k == 2 else .04)*v,
                          v, z) for v, z in [*contour, contour[0]]]
            tube(ring, 1.32, 6+k % 2, 8)


def blocks():
    def vertical(u, v, z):
        return -v, u, z - v*.09

    carved_part(vertical, [(6, 34), (10, 38), (18, 38), (37, 23), (42, 23)], 18, 8)
    carved_part(vertical, [(44, 21), (54, 31), (89, 31), (100, 21), (106, 19)], 21, 8)
    carved_part(vertical, [(106, 19), (117, 33), (152, 33), (166, 25), (171, 25)], 23, 8)
    if kind == 2:
        for s in (-1, 0, 1):
            rivet(vertical, 12, s*22, 18, 1.65)
    binding(vertical, 43, 25, 23)
    binding(vertical, 170, 27, 24)
    for s in (-1, 1):
        def arm(u, v, z):
            return s*u, 132+s*v, z-6

        def leg(u, v, z):
            return s*(12+.155*u)-.988*v, 167+.988*u+s*.155*v, z

        carved_part(arm, [(12, 14), (32, 19), (70, 19), (83, 13), (89, 13)], 14, 6, True)
        carved_part(arm, [(89, 12), (109, 20), (114, 20)], 12, 5, True)
        binding(arm, 89, 15, 15)
        carved_part(leg, [(0, 11), (19, 15), (48, 15), (58, 11), (63, 11)], 14, 5)
        carved_part(leg, [(63, 10), (72, 13), (96, 13), (106, 10)], 11, 4.5)
        carved_part(leg, [(107, 10), (124, 19), (128, 19)], 11, 4)
        binding(leg, 63, 13, 15)
        binding(leg, 107, 12, 12.5)


def bundle(origin, dx, dy, profile, bindings):
    def local(u, v, z):
        return (origin[0]+dx*u-dy*v, origin[1]+dy*u+dx*v, origin[2]+z)
    straw(local, profile)
    for u, w in bindings:
        for k in range(4):
            ring = []
            for j in range(65):
                a = tau*j/64
                offset = (k-1.5)*2.05 + (2.45 if k == 2 else .78)*sin(a+1.6*k)
                rho = w + (.73 if k == 2 else 0)
                ring.append(local(u+offset, rho*cos(a), rho*sin(a)))
            tube(ring, 1.3, 6+k % 2, 8)


def straw_body():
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


def build():
    if kind == 0:
        straw_body()
    else:
        blocks()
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
    # Only straw, cord and twine are rounded. Preserve the flat facet normals.
    soft = {6, 7, 8, 9, 10} if kind == 1 else {8, 9, 10}
    mesh.polygons.foreach_set('use_smooth', [not kind or i in soft for i in indices])
    verts.clear()
    faces.clear()
    indices.clear()
    return obj


args = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else ['0', '1', '2']
for kind in map(int, args):
    random.seed(8344)
    scene.cycles.samples = 80 if kind == 2 else 48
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
        slots.append(material('Cut end', (.12, .04, .015)) if kind == 1 else slots[0])
        slots.append(material('Crack', (.032, .006, .003)))
        slots.append(material('Glint', (.62, .39, .14) if kind == 1 else (.21, .28, .36)))
        slots.append(material('Rivet', (.69, .48, .20), .72, .29))
    slots.append(material('Band', (.26, .11, .023), .74) if kind == 2 else material('Twine', (.026, .009, .004)))
    slots.append(material('Band', (.49, .25, .07), .74) if kind == 2 else material('Twine', (.087, .034, .009)))
    for value in (1, .62, .83):
        slots.append(yarn(False, value))
    if kind == 2:
        # A narrow studio strip reflects diagonally across the black iron plates.
        strip = light((-64, -145, 215), 129000, 29, (.67, .81, 1))
        strip.shape = 'RECTANGLE'
        strip.size_y = 320
        strip_object = bpy.context.object
        strip_object.visible_diffuse = False
        strip_object.rotation_euler.z = -.65
        slots.append(material('Honed bevel', (.44, .51, .59), .72, .29))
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
    if kind == 2:
        bpy.data.objects.remove(strip_object, do_unlink=True)
    for item in [obj, *tails.values()]:
        bpy.data.objects.remove(item, do_unlink=True)
