"""Run from the project root with blender -b -t 4 -P tools/dolls.py."""
import os
import bpy
import random
import sys
from math import sin, cos, tau, sqrt
from mathutils import Vector

scene = bpy.context.scene
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
scene.render.engine = 'CYCLES'
scene.cycles.samples = 24
scene.cycles.max_bounces = 3
scene.cycles.use_denoising = False
scene.render.film_transparent = True
scene.render.resolution_x = scene.render.resolution_y = 768
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.world.node_tree.nodes['Background'].inputs[0].default_value = (.46,.51,.64,1)
bpy.ops.object.camera_add(location=(0,-149,550))
scene.camera = bpy.context.object
scene.camera.data.type = 'ORTHO'
scene.camera.data.ortho_scale = 318
scene.camera.data.clip_end = 1000

def light(pos, power, size, color):
    bpy.ops.object.light_add(type='AREA',location=pos)
    lamp = bpy.context.object
    lamp.rotation_euler = (Vector((0,-140,0))-lamp.location).to_track_quat('-Z','Y').to_euler()
    lamp.data.energy = power
    lamp.data.shape = 'DISK'
    lamp.data.size = size
    lamp.data.color = color

light((-180,65,230), 1900000, 165, (1,.87,.69))
light((145,-85,-90), 1900000, 125, (1,.77,.46))
light((-110,-260,-48), 760000, 120, (.67,.8,1))
light((100,-240,190), 350000, 125, (.8,.84,1))

def material(name,color,metal=0,rough=.55):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*color,1)
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Roughness'].default_value = rough
    return mat

def point(x,y,z):
    return Vector((x,-y,z))

# Build a solid swept mesh along each stem. Use a transported cross section
# so that the winding of the bow remains continuous through the loops.
def tube(coords,radii,mat,sides=7):
    pts = [point(*p) for p in coords]
    start = len(verts)
    axis = Vector((0,0,1))
    for i,p in enumerate(pts):
        tangent = (pts[min(i+1,len(pts)-1)]-pts[max(0,i-1)]).normalized()
        if abs(axis.dot(tangent))>.99:
            axis = Vector((0,1,0))
        across = tangent.cross(axis).normalized()
        axis = across.cross(tangent)
        r = radii[i] if isinstance(radii,list) else radii
        for j in range(sides):
            a = tau*j/sides
            verts.append(p+r*(cos(a)*axis+sin(a)*across))
            if i:
                v = start+i*sides+j
                w = start+i*sides+(j+1)%sides
                faces.append((v-sides,w-sides,w,v))
                indices.append(mat)
    faces.extend([tuple(reversed(range(start,start+sides))),tuple(range(len(verts)-sides,len(verts)))])
    indices.extend([mat,mat])

def curve(points,radius,mat):
    pts = [Vector(p) for p in [points[0],*points,points[-1]]]
    path = []
    for a,b,c,d in zip(pts,pts[1:],pts[2:],pts[3:]):
        for j in range(8):
            t = j/8
            path.append((2*b+(c-a)*t+(2*a-5*b+4*c-d)*t*t+(3*b-a-3*c+d)*t**3)*.5)
    tube(path+[pts[-1]],radius,mat,12)

def bundle(origin,dx,dy,profile,bindings):
    # Radial profiles give the stems a flared cut and pinched joints.
    def local(u,v,z):
        return (origin[0]+dx*u-dy*v,origin[1]+dy*u+dx*v,origin[2]+z)
    width = max(w for _,w in profile)
    layers = [(.18,8),(.51,18),(.77,25),(1,37),(1.05,13)]
    if kind:
        layers = [(.22,6),(.64,12),(.96,17)]
    for fraction,count in layers:
        for j in range(count):
            a = tau*(j+random.random()*.38)/count
            shift = random.uniform(-.15,.15)
            radius = width*(.105 if kind==0 else .20)*random.uniform(.72,1.1)
            if fraction>1:
                radius *= .34
            coords, radii = [],[]
            for k,(u,w) in enumerate(profile):
                t = k/(len(profile)-1)
                phi = a+shift*sin(t*6)+(.28 if not kind else .1)*t
                rho = fraction*w*(1+random.uniform(-.045,.045))
                if not k or k==len(profile)-1:
                    u += random.uniform(-3,3) if not kind else random.uniform(-1,1)
                coords.append(local(u,rho*cos(phi),rho*sin(phi)))
                radii.append(radius*(w/width)**.62)
            tube(coords,radii,random.randrange(6),6 if kind!=2 else 10)
    for u,w in bindings:
        for k in range(4):
            ring = []
            for j in range(49):
                a = tau*j/48
                ring.append(local(u+(k-1.5)*1.56+sin(a+k)*.65,w*cos(a),w*sin(a)))
            tube(ring,1.13,6+k%2)

def build():
    bundle((0,0,0),0,1,[(4,37),(10,37),(23,30),(39,20),(44,19),(54,24),(69,29),(84,28),(98,22),(106,17),(115,25),(136,34),(152,32),(170,24),(175,22)],[(43,22),(105,21),(170,27)])
    for s in [-1,1]:
        bundle((0,132,-5),s,0,[(0,15),(32,16),(48,19),(63,18),(78,15),(87,10),(92,10),(104,16),(115,20)],[(89,12.5)])
        bundle((s*12,167,0),s*.155,.988,[(0,10),(11,13),(30,17),(46,16),(60,10),(65,9),(74,12),(85,13),(98,12),(105,9),(110,9),(117,14),(129,20)],[(63,11.5),(107,11.5)])
    # Cord wraps behind the neck, with two free ends hanging in front of the arms.
    for k in range(3):
        tube([(22*cos(tau*j/60),104+3*k+2*sin(tau*j/60),22*sin(tau*j/60)) for j in range(61)],2.15,8,10)
    for s in [-1,1]:
        lift = 6 if s==1 else 0
        curve([(0,109,28),(s*18,101,33),(s*43,84-lift,26),(s*48,95-lift,24),(s*36,109,29),(s*17,113,35),(0,108,32)],2.6,8)
        curve([(0,108,30),(s*22,126,44),(s*52,166+lift,32),(s*61,200,20),(s*73,232+lift,27),(s*91,251+lift*2,36)],2.35,8)
    for k in [-1,0,1]:
        tube([(k*3+sin(tau*j/44)*1.5,109+7*cos(tau*j/44),32+7*sin(tau*j/44)) for j in range(45)],2.5,8,10)

colors = [(.59,.355,.122),(.295,.091,.029),(.31,.38,.47)]
args = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else ['0','1','2']
for kind in map(int,args):
    random.seed(8344)
    verts, faces, indices = [],[],[]
    build()
    mesh = bpy.data.meshes.new('Bound doll')
    mesh.from_pydata(verts,[],faces)
    obj = bpy.data.objects.new('Doll',mesh)
    scene.collection.objects.link(obj)
    for factor in [.45,.65,.82,1,1.22,1.5]:
        mesh.materials.append(material('Stem',[v*factor for v in colors[kind]],.86 if kind==2 else 0,.32 if kind==2 else .6))
    mesh.materials.append(material('Twine',(.028,.012,.006)))
    mesh.materials.append(material('Twine',(.066,.031,.012)))
    mesh.materials.append(material('Vermilion',(.67,.009,.014),.07,.35))
    mesh.polygons.foreach_set('material_index',indices)
    mesh.polygons.foreach_set('use_smooth',[True]*len(indices))
    for side in ['red','blue']:
        if side=='blue':
            mesh.materials[8] = material('Turquoise',(.005,.42,.51),.15,.3)
        scene.render.filepath = os.path.abspath(f'public/{side}{kind}.png')
        bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(obj,do_unlink=True)
