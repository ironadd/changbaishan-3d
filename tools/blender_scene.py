"""Build a portable Cycles scene and JPEG from a mountain GLB in Blender 5.3.

  blender -b --factory-startup -P tools/blender_scene.py -- --glb exports/emeishan-3d.glb
  blender -b --factory-startup -P tools/blender_scene.py -- --glb exports/changbaishan-3d.glb

The default output directory is exports/ at the project root. Supply --out to
choose another directory, and --terrain to use a matching alternate terrain.bin.
"""
import argparse
import json
import math
from pathlib import Path
import struct
import sys

import bpy
from mathutils import Vector
import numpy as np


def options():
    root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--glb", type=Path)
    parser.add_argument("--terrain", type=Path, default=root / "public" / "terrain.bin")
    parser.add_argument("--out", type=Path, default=root / "exports")
    parser.add_argument("--samples", type=int, default=32)
    parser.add_argument("--width", type=int, default=1600)
    parser.add_argument("--preview-only", action="store_true")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    if args.glb is None:
        site = json.loads((root / "package.json").read_text(encoding="utf-8"))["name"]
        args.glb = root / "exports" / (site + ".glb")
    args.out.mkdir(exist_ok=True, parents=True)
    return args


def load_model(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    bpy.ops.import_scene.gltf(filepath=str(path.resolve()), import_pack_images=True)
    with path.open("rb") as stream:
        stream.seek(12)
        length, kind = struct.unpack("<I4s", stream.read(8))
        if kind != b"JSON":
            raise ValueError("Expected GLB 2.0 JSON chunk")
        info = json.loads(stream.read(length))
    notice = info["asset"].get("copyright")
    if notice:
        bpy.data.texts.new("LICENSE & DATA").write(notice)
    cameras = [obj for obj in scene.objects if obj.type == 'CAMERA']
    if len(cameras) < 6:
        raise ValueError("Expected at least six preset cameras in the mountain GLB")
    emei = any(c.name == "金顶" for c in cameras)
    main = "金顶" if emei else "天池全景"
    scene.camera = next(c for c in cameras if c.name == main)
    scene.name = "峨眉山 · 金顶" if emei else "长白山 · 天池"
    if emei:
        scene.camera.data.lens *= 1.115
    else:
        scene.camera.location.z = 2410
        scene.camera.data.shift_y = -.161
        scene.camera.data.lens *= 1.25
    for obj in cameras:
        obj.data.clip_start = 0.08
        obj.data.clip_end = 60000
        obj.data.display_size = 1 if emei else 8
    return scene, emei


def node(tree, kind, x, y, title=""):
    result = tree.nodes.new(kind)
    result.location = x, y
    result.label = title
    return result


def mountains(scene, emei, path):
    """Extend the GLB's detailed central tiles with the same public DEM."""
    if not path.exists():
        print("No outer elevation file supplied. Keeping the GLB extent.")
        return
    grid = np.fromfile(path, dtype="<i2").reshape((1537, 1537))
    edge = 1024 if emei else 6656 if any('银环湖' in o.name for o in scene.objects) else 4096
    step = 16 if emei else 32
    # Keep the original vertex spacing along the join. In the distant hills
    # 128 m samples are sufficient. Blender +Y is north, opposite DEM rows.
    axis = np.concatenate((np.arange(-18432, -edge, 128),
                           np.arange(-edge, edge, step),
                           np.arange(edge, 18433, 128)))
    u, v = np.meshgrid(axis, axis)
    x, y = u / 24 + 768, 768 - v / 24
    i, j = np.minimum(x.astype(int), 1535), np.minimum(y.astype(int), 1535)
    a, b = x-i, y-j
    z = ((1-a)*((1-b)*grid[j,i] + b*grid[j+1,i])
         + a*((1-b)*grid[j,i+1] + b*grid[j+1,i+1])) * .25
    for obj in scene.objects:
        if obj.type != 'MESH' or not obj.name.startswith("地形 "):
            continue
        co = np.empty(len(obj.data.vertices) * 3, dtype=np.float32)
        obj.data.vertices.foreach_get("co", co)
        co = co.reshape((-1, 3))
        boundary = co[np.abs(co[:, :2]).max(axis=1) == edge]
        z[np.searchsorted(axis, boundary[:, 1]), np.searchsorted(axis, boundary[:, 0])] = boundary[:, 2]
    w = len(axis)
    keep = np.maximum(abs(u), abs(v)) >= edge
    id_grid = np.full(z.shape, -1, dtype=int)
    id_grid[keep] = np.arange(keep.sum())
    valid = keep[:-1,:-1] & keep[:-1,1:] & keep[1:,:-1] & keep[1:,1:]
    r, c = np.nonzero(valid)
    faces = np.column_stack((id_grid[r,c], id_grid[r,c+1], id_grid[r+1,c+1], id_grid[r+1,c]))
    positions = np.column_stack((u[keep], v[keep], z[keep]))
    mesh = bpy.data.meshes.new("远山 · DEM")
    mesh.from_pydata(positions.tolist(), [], faces.tolist(), shade_flat=False)
    mesh.update()
    distant = bpy.data.objects.new("远山 · DEM", mesh)
    scene.collection.objects.link(distant)
    mat = bpy.data.materials.new("远山 · 林线")
    mesh.materials.append(mat)
    tree = mat.node_tree
    bsdf = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs["Base Color"].default_value = ((.052, .104, .047, 1) if emei
                                                else (.127, .131, .069, 1))
    bsdf.inputs["Roughness"].default_value = .96
    if not emei:
        coords = node(tree, "ShaderNodeTexCoord", -900, 50)
        field = node(tree, "ShaderNodeTexNoise", -648, 50)
        field.inputs["Scale"].default_value = .0038
        field.inputs["Detail"].default_value = 6
        colours = node(tree, "ShaderNodeValToRGB", -365, 50, "林地与碎石")
        colours.color_ramp.elements[0].position = .275
        colours.color_ramp.elements[0].color = (.046, .069, .028, 1)
        colours.color_ramp.elements[1].position = .77
        colours.color_ramp.elements[1].color = (.24, .201, .139, 1)
        tree.links.new(coords.outputs["Object"], field.inputs[0])
        tree.links.new(field.outputs[0], colours.inputs[0])
        tree.links.new(colours.outputs[0], bsdf.inputs["Base Color"])


def cloud_sea(scene):
    # Exponential radial spacing keeps high-frequency detail near the summit.
    # A relief surface renders quickly when the camera looks across the inversion.
    phi = np.linspace(0, 2*np.pi, 641)[:-1]
    r = np.geomspace(36, 18000, 265)[:, None]
    x, y = np.cos(phi)*r, np.sin(phi)*r
    z = np.full_like(x, -194.)
    rng = np.random.default_rng(3077)
    for size, height in [(860, 73), (370, 43), (140, 34), (62, 18), (24, 8), (10, 4)]:
        field = rng.uniform(-1, 1, (256, 256))
        u, v = x/size, y/size
        i, j = np.floor(u).astype(int), np.floor(v).astype(int)
        a, b = u-i, v-j
        a, b = a*a*(3-2*a), b*b*(3-2*b)
        n = ((1-a)*((1-b)*field[j%256,i%256] + b*field[(j+1)%256,i%256])
             + a*((1-b)*field[j%256,(i+1)%256] + b*field[(j+1)%256,(i+1)%256]))
        z += height * (.33 - abs(n)) * np.minimum(1., 58*size/r)
    positions = np.column_stack((x.ravel(), y.ravel(), z.ravel()))
    ids = np.arange(z.size).reshape(z.shape)
    following = np.roll(ids, -1, axis=1)
    faces = np.column_stack([p.ravel() for p in
                             (ids[:-1], ids[1:], following[1:], following[:-1])])
    mesh = bpy.data.meshes.new("云海")
    mesh.from_pydata(positions.tolist(), [], faces.tolist(), shade_flat=False)
    mesh.update()
    clouds = bpy.data.objects.new("云海", mesh)
    scene.collection.objects.link(clouds)
    mat = bpy.data.materials.new("云海 · 晨晖")
    mesh.materials.append(mat)
    tree = mat.node_tree
    bsdf = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs["Roughness"].default_value = 1
    bsdf.inputs["Base Color"].default_value = (.92, .88, .85, 1)
    bsdf.inputs["Emission Color"].default_value = (.81, .64, .61, 1)
    bsdf.inputs["Emission Strength"].default_value = .38
    coords = node(tree, "ShaderNodeTexCoord", -760, -70)
    wisps = node(tree, "ShaderNodeTexNoise", -500, -70)
    wisps.inputs["Scale"].default_value = .028
    wisps.inputs["Detail"].default_value = 5
    bump = node(tree, "ShaderNodeBump", -240, -70)
    bump.inputs["Strength"].default_value = .65
    bump.inputs["Distance"].default_value = 3.8
    tree.links.new(coords.outputs["Object"], wisps.inputs[0])
    tree.links.new(wisps.outputs[0], bump.inputs["Height"])
    tree.links.new(bump.outputs[0], bsdf.inputs["Normal"])
    haze(mat, 300, 14000, (.94, .72, .61, 1))


def haze(mat, start, end, fog):
    # Only the mountain surfaces receive this economical distance haze.
    tree = mat.node_tree
    output = next(n for n in tree.nodes if n.type == 'OUTPUT_MATERIAL')
    previous = output.inputs["Surface"].links[0].from_socket
    x, y = output.location
    output.location.x += 550
    distance = node(tree, "ShaderNodeCameraData", x-240, y+430)
    fade = node(tree, "ShaderNodeMapRange", x, y+440, "大气透视 · 米")
    fade.inputs["From Min"].default_value = start
    fade.inputs["From Max"].default_value = end
    fade.inputs["To Max"].default_value = .825
    fade.interpolation_type = 'SMOOTHSTEP'
    fade.clamp = True
    air = node(tree, "ShaderNodeEmission", x, y-180, "天际")
    air.inputs["Color"].default_value = fog
    mix = node(tree, "ShaderNodeMixShader", x+300, y)
    tree.links.new(distance.outputs["View Distance"], fade.inputs[0])
    tree.links.new(fade.outputs[0], mix.inputs[0])
    tree.links.new(previous, mix.inputs[1])
    tree.links.new(air.outputs[0], mix.inputs[2])
    tree.links.new(mix.outputs[0], output.inputs["Surface"])


def surface_details(emei):
    for mat in bpy.data.materials:
        if mat.name.startswith(("山体", "远山")):
            if emei:
                haze(mat, 80, 15400, (.59, .63, .71, 1))
            else:
                haze(mat, 3500, 21500, (.40, .581, .77, 1))
        if mat.name.startswith("天池 · 岸线"):
            tree = mat.node_tree
            bsdf = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
            bsdf.inputs["Roughness"].default_value = .215
            coords = node(tree, "ShaderNodeTexCoord", -920, -580)
            stretch = node(tree, "ShaderNodeVectorMath", -710, -580)
            stretch.operation = "MULTIPLY"
            stretch.inputs[1].default_value = (.21, .68, 1)
            waves = node(tree, "ShaderNodeTexNoise", -490, -580, "水纹")
            waves.inputs["Scale"].default_value = .48
            waves.inputs["Detail"].default_value = 3
            bump = node(tree, "ShaderNodeBump", -230, -540)
            bump.inputs["Strength"].default_value = .42
            bump.inputs["Distance"].default_value = .39
            tree.links.new(coords.outputs["Object"], stretch.inputs[0])
            tree.links.new(stretch.outputs[0], waves.inputs[0])
            tree.links.new(waves.outputs[0], bump.inputs["Height"])
            tree.links.new(bump.outputs[0], bsdf.inputs["Normal"])


def field(tree, scale, y, title, detail=4, distortion=.2):
    """Anisotropic procedural texture in world metres, continuous across tiles."""
    xyz = node(tree, 'ShaderNodeNewGeometry', -1570, y)
    stretch = node(tree, 'ShaderNodeVectorMath', -1370, y)
    stretch.operation = 'MULTIPLY'
    stretch.inputs[1].default_value = scale
    noise = node(tree, 'ShaderNodeTexNoise', -1150, y, title)
    noise.inputs['Scale'].default_value = 1
    noise.inputs['Detail'].default_value = detail
    noise.inputs['Roughness'].default_value = .62
    noise.inputs['Distortion'].default_value = distortion
    tree.links.new(xyz.outputs['Position'], stretch.inputs[0])
    tree.links.new(stretch.outputs[0], noise.inputs[0])
    return noise.outputs['Fac']


def ramp(tree, source, y, stops):
    palette = node(tree, 'ShaderNodeValToRGB', -850, y)
    items = palette.color_ramp.elements
    for i, (p, color) in enumerate(stops):
        item = items[i] if i < 2 else items.new(p)
        item.position = p
        item.color = (*color, 1)
    tree.links.new(source, palette.inputs[0])
    return palette.outputs['Color']


def tint(tree, socket, color, amount, y):
    if not socket.is_linked:
        tree.links.new(color, socket)
        return
    combine = node(tree, 'ShaderNodeMixRGB', -440, y)
    combine.blend_type = 'MULTIPLY'
    combine.inputs[0].default_value = amount
    tree.links.new(socket.links[0].from_socket, combine.inputs[1])
    tree.links.new(color, combine.inputs[2])
    tree.links.new(combine.outputs[0], socket)


def relief(tree, bsdf, source, distance, strength, y):
    normal = bsdf.inputs['Normal']
    bump = node(tree, 'ShaderNodeBump', -405, y)
    bump.inputs['Distance'].default_value = distance
    bump.inputs['Strength'].default_value = strength
    if normal.is_linked:
        tree.links.new(normal.links[0].from_socket, bump.inputs['Normal'])
    tree.links.new(source, bump.inputs['Height'])
    tree.links.new(bump.outputs['Normal'], normal)


def water_mist(scene):
    """A single soft-edged scattering volume, densest at the plunge pool."""
    bpy.ops.mesh.primitive_cube_add(size=2, location=(-454, 3151, -86))
    mist = bpy.context.object
    mist.name = '长白瀑布 · 潭底飞雾'
    mist.scale = (29, 19, 17)
    mist.display_type = 'WIRE'
    mat = bpy.data.materials.new('水雾 · 飞溅与扩散')
    mist.data.materials.append(mat)
    tree = mat.node_tree
    tree.nodes.clear()
    coords = node(tree, 'ShaderNodeTexCoord', -1570, 680)
    radius = node(tree, 'ShaderNodeVectorMath', -1280, 680)
    radius.operation = 'DISTANCE'
    radius.inputs[1].default_value = (.5, .5, .35)
    tree.links.new(coords.outputs['Generated'], radius.inputs[0])
    falloff = node(tree, 'ShaderNodeMapRange', -980, 680)
    falloff.inputs['From Min'].default_value = .04
    falloff.inputs['From Max'].default_value = .49
    falloff.inputs['To Min'].default_value = .12
    falloff.inputs['To Max'].default_value = 0
    falloff.interpolation_type = 'SMOOTHSTEP'
    tree.links.new(radius.outputs['Value'], falloff.inputs[0])
    whorls = field(tree, (.115, .122, .084), 130, '雾团', 3)
    wisps = ramp(tree, whorls, 130, [(.345, (.02,)*3), (.68, (1.1,)*3)])
    density = node(tree, 'ShaderNodeMath', -520, 450)
    density.operation = 'MULTIPLY'
    tree.links.new(falloff.outputs[0], density.inputs[0])
    tree.links.new(wisps, density.inputs[1])
    volume = node(tree, 'ShaderNodeVolumePrincipled', -250, 480)
    volume.inputs['Color'].default_value = (.94, .98, 1, 1)
    volume.inputs['Emission Color'].default_value = (.7, .85, 1, 1)
    tree.links.new(density.outputs[0], volume.inputs['Density'])
    glow = node(tree, 'ShaderNodeMath', -480, 100)
    glow.operation = 'MULTIPLY'
    glow.inputs[1].default_value = .27
    tree.links.new(density.outputs[0], glow.inputs[0])
    tree.links.new(glow.outputs[0], volume.inputs['Emission Strength'])
    output = node(tree, 'ShaderNodeOutputMaterial', 80, 480)
    tree.links.new(volume.outputs[0], output.inputs['Volume'])

    # Eddy mist at the two forest cascades. Share the generated volume
    # coordinates of the main waterfall, but shorten the falloff on the ledges.
    if any(obj.name.startswith('绿渊潭 · 悬泉') for obj in scene.objects):
        for x, y, z, sx, sy, sz in [(129,6106,-452.6,8,5,4.6), (119,6104,-453,4,3,3.5),
                                  (129.5,6099.7,-437.6,3.5,2.7,2.6), (120,6101.6,-446,2.8,2.1,1.8)]:
            cloud=mist.copy()
            cloud.name='绿渊潭 · 水雾'
            scene.collection.objects.link(cloud)
            cloud.location=(x,y,z)
            cloud.scale=(sx,sy,sz)

    # Frozen splash arcs and detached spray on either side of the two jets.
    rng = np.random.default_rng(2189)
    count = 4800
    age = rng.random(count)
    side = rng.choice([-1., 1.], count)
    angle = rng.uniform(0, 2*np.pi, count)
    spread = (4+13*rng.random(count))*age
    x = -454 + side*4.6 + spread*np.cos(angle) + rng.normal(0, 2, count)
    y = 3148 + spread*np.sin(angle) + rng.normal(0, 2, count)
    z = -90 + 4*age*(1-age)*rng.gamma(1.55, 3., count)
    # Tetrahedrons share a single mesh and material, independent of camera.
    template = np.array([[0,0,1.7], [1,0,-.55], [-.5,.87,-.55], [-.5,-.87,-.55]])
    points = np.column_stack((x,y,z))[:,None,:] + template * rng.uniform(.018,.115,(count,1,1))
    tri = np.array([[0,1,2], [0,2,3], [0,3,1], [1,3,2]]) + 4*np.arange(count)[:,None,None]
    mesh = bpy.data.meshes.new('瀑底飞沫')
    mesh.from_pydata(points.reshape((-1,3)).tolist(), [], tri.reshape((-1,3)).tolist())
    mesh.update()
    scene.collection.objects.link(bpy.data.objects.new('长白瀑布 · 飞沫', mesh))
    drops = bpy.data.materials.new('泡沫 · 散射')
    mesh.materials.append(drops)
    bsdf = next(n for n in drops.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Emission Color'].default_value = (.68,.84,1,1)
    bsdf.inputs['Emission Strength'].default_value = .55


def changbai_details(scene):
    """Enhance the imported geometry without altering the source GLB or camera rigs."""
    rocks = set()
    for obj in list(scene.objects):
        if obj.type != 'MESH' or not obj.active_material:
            continue
        if obj.parent and obj.parent.name.startswith(('瀑口 ·', '河槽与潭边', '二道白河', '泉滩 ·', '苔岩')):
            rocks.add(obj.active_material)
        if not obj.name.startswith('长白瀑布 · 水帘'):
            continue
        # Break up the parallel edges of the GLB strips. Keep the lip fixed
        # and let the two main streams fan out as gravity accelerates them.
        mesh = obj.data
        points = np.empty((len(mesh.vertices), 3), dtype=np.float32)
        mesh.vertices.foreach_get('co', points.ravel())
        x, y, z = points.T
        t = np.sqrt(np.clip((-22-z)/68, 0, 1))
        direction = np.sign(np.mean(x)+454)
        mid = float(np.mean(x))
        x += (direction * 1.95 * np.sin(2.78*t)
              + (x-mid)*(.28*t*t-.11)
              + t*(.49*np.sin(x*1.18+z*.38) + .34*np.cos(z*.89+mid) + .22*np.sin(x*8.4+z*1.3)))
        y += t*(.68*np.sin(z*.27+x*1.53) + .35*np.cos(z*.86-x*.96))
        mesh.vertices.foreach_set('co', points.ravel())
        mesh.update()
        mesh.shade_smooth()

    for mat in list(bpy.data.materials):
        if not mat.node_tree:
            continue
        tree = mat.node_tree
        bsdf = next((n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if not bsdf:
            continue
        base = bsdf.inputs['Base Color']
        if mat in rocks or mat.name.startswith('山体'):
            strata = field(tree, (.37, .43, 1.12), -1040, '火山岩层', 5, .41)
            grain = field(tree, (2.1, 1.8, 3.9), -1650, '细碎岩纹', 3)
            bands = ramp(tree, strata, -1040, [
                (.25, (.19, .21, .24)), (.72, (1.54, 1.42, 1.29)),
                (.435, (.46, .48, .52)), (.52, (1.03, .93, .81))])
            tint(tree, base, bands, .91 if mat in rocks else .39, -1040)
            relief(tree, bsdf, grain, .085, .61, -1650)
            relief(tree, bsdf, strata, .27, .76 if mat in rocks else .44, -1360)
            if mat in rocks:
                tree.links.new(base.links[0].from_socket, bsdf.inputs['Emission Color'])
                bsdf.inputs['Emission Strength'].default_value = .47 if mat.name.startswith('苔岩') else .29
        elif mat.name.startswith('岳桦 · 林叶') and base.is_linked:
            # Diffuse light transmitted through a thin leaf on backlit slopes.
            tree.links.new(base.links[0].from_socket, bsdf.inputs['Emission Color'])
            bsdf.inputs['Emission Strength'].default_value = .18
        elif mat.name.startswith('绿渊潭 · 悬泉'):
            threads = field(tree, (5.4, 4.8, .42), -1030, '飞流细丝', 4, .34)
            white = ramp(tree, threads, -1030, [
                (.3, (.29, .37, .43)), (.69, (1, 1, 1)), (.51, (.72, .84, .88))])
            tree.links.new(white, base)
            tree.links.new(white, bsdf.inputs['Emission Color'])
            bsdf.inputs['Emission Strength'].default_value = .46
            relief(tree, bsdf, threads, .065, .4, -1080)
        elif mat.name.startswith('长白瀑布 · 水帘'):
            threads = field(tree, (2.8, 2.4, .19), -950, '竖向水丝', 4, .43)
            mist = field(tree, (.63, .54, .38), -1480, '水沫', 4, .74)
            white = ramp(tree, threads, -950, [
                (.29, (.15, .26, .35)), (.71, (1, 1, 1)), (.51, (.66, .83, .96))])
            tree.links.new(white, base)
            tree.links.new(white, bsdf.inputs['Emission Color'])
            bsdf.inputs['Emission Strength'].default_value = .36
            bsdf.inputs['Roughness'].default_value = .31
            alpha = ramp(tree, mist, -1480, [(.31, (.10,)*3), (.67, (1,)*3)])
            tree.links.new(alpha, bsdf.inputs['Alpha'])
            relief(tree, bsdf, threads, .11, .62, -1080)
        elif mat.name.startswith(('瀑底与下游', '闼门至瀑顶', '聚龙泉 · 泉眼')):
            foam = field(tree, (1.12, .82, .74), -970, '回流与漩涡', 5, .83)
            flecks = ramp(tree, foam, -950, [(.30, (.21,.26,.30)), (.72, (1.28,1.14,1.05))])
            tint(tree, base, flecks, .8, -950)
            relief(tree, bsdf, foam, .21, .69, -1290)
        elif mat.name.startswith(('银环湖 · 湖面', '绿渊潭 · 潭面')):
            ripples = field(tree, (.48, 1.7, .11), -1300, '林下涟漪', 5, .33)
            relief(tree, bsdf, ripples, .048, .39, -1110)
            bsdf.inputs['Roughness'].default_value = .118
            bsdf.inputs['IOR'].default_value = 1.337
        elif mat.name.startswith('天池 · 岸线'):
            wind = field(tree, (.0016, .0036, .001), -1180, '风区与云影', 5, .43)
            ripples = field(tree, (.018, .064, .005), -1820, '风浪', 4, .36)
            patches = ramp(tree, wind, -1160, [
                (.27, (.26,.36,.52)), (.76, (1.21,1.37,1.42)), (.54, (.67,.78,.91))])
            tint(tree, base, patches, .84, -1150)
            relief(tree, bsdf, ripples, 1.27, .43, -1550)
            bsdf.inputs['Roughness'].default_value = .152
            bsdf.inputs['IOR'].default_value = 1.337
    water_mist(scene)
    if any(obj.name.startswith('绿渊潭 · 悬泉') for obj in scene.objects):
        # Local bounce from open sky and pond, scoped to the shadowed face.
        fill = bpy.data.lights.new('绿渊潭 · 漫反射', 'AREA')
        fill.energy, fill.shape, fill.size = 6700, 'DISK', 25
        fill.color = (.82,.93,1)
        obj = bpy.data.objects.new(fill.name, fill)
        scene.collection.objects.link(obj)
        obj.location = (153,6120,-424)
        obj.rotation_euler = (Vector((128,6099,-440))-obj.location).to_track_quat('-Z','Y').to_euler()
        obj.visible_glossy = False


def daylight(scene, emei):
    scene.world = bpy.data.worlds.new("金顶晨光" if emei else "天池晴空")
    tree = scene.world.node_tree
    tree.nodes.clear()
    output = node(tree, "ShaderNodeOutputWorld", 360, 0)
    sky = node(tree, "ShaderNodeTexSky", -380, 0, "高山大气")
    env = node(tree, "ShaderNodeBackground", 0, 0)
    altitude = math.radians(11 if emei else 28)
    azimuth = math.radians(115 if emei else 106)
    sky.sky_type = 'MULTIPLE_SCATTERING'
    sky.altitude = 3077 if emei else 2189
    sky.sun_disc = False
    sky.sun_elevation = altitude
    sky.sun_rotation = azimuth
    sky.aerosol_density = 1.3 if emei else .87
    env.inputs["Strength"].default_value = .235 if emei else .092
    tree.links.new(sky.outputs[0], env.inputs[0])
    tree.links.new(env.outputs[0], output.inputs[0])
    if emei:
        # Low sun colours above the inversion. Sky illumination and reflections
        # still use the physical atmosphere instead of this camera gradient.
        output.location.x = 840
        coords = node(tree, "ShaderNodeTexCoord", -920, -450)
        xyz = node(tree, "ShaderNodeSeparateXYZ", -700, -450)
        up = node(tree, "ShaderNodeMath", -495, -450)
        up.operation = 'ABSOLUTE'
        tint = node(tree, "ShaderNodeValToRGB", -260, -450, "晨霞")
        stops = tint.color_ramp.elements
        stops[0].color = (1.25, .72, .46, 1)
        stops[1].color = (.039, .076, .213, 1)
        stops.new(.052).color = (1.41, .80, .48, 1)
        stops.new(.135).color = (.62, .54, .57, 1)
        stops.new(.235).color = (.29, .39, .56, 1)
        horizon = node(tree, "ShaderNodeBackground", 115, -450)
        path = node(tree, "ShaderNodeLightPath", 150, 365)
        mix = node(tree, "ShaderNodeMixShader", 535, 0)
        tree.links.new(coords.outputs["Generated"], xyz.inputs[0])
        tree.links.new(xyz.outputs["Z"], up.inputs[0])
        tree.links.new(up.outputs[0], tint.inputs[0])
        tree.links.new(tint.outputs[0], horizon.inputs[0])
        tree.links.new(path.outputs["Is Camera Ray"], mix.inputs[0])
        tree.links.new(env.outputs[0], mix.inputs[1])
        tree.links.new(horizon.outputs[0], mix.inputs[2])
        tree.links.new(mix.outputs[0], output.inputs[0])
    sun = bpy.data.lights.new("日光", 'SUN')
    sun.energy = 4.65 if emei else 4.35
    sun.color = (1, .636, .36) if emei else (1, .94, .86)
    sun.angle = math.radians(1.75 if emei else 1.1)
    light = bpy.data.objects.new("日光", sun)
    scene.collection.objects.link(light)
    direction = Vector((math.cos(altitude)*math.sin(azimuth),
                        math.cos(altitude)*math.cos(azimuth), math.sin(altitude)))
    light.location = direction * (450 if emei else 5000)
    light.rotation_euler = (-direction).to_track_quat('-Z', 'Y').to_euler()


def render_settings(scene, args, emei):
    scene.render.engine = 'CYCLES'
    cycles = scene.cycles
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for backend in ('OPTIX', 'CUDA', 'METAL', 'HIP', 'ONEAPI'):
        try:
            prefs.compute_device_type = backend
            prefs.get_devices()
        except (TypeError, RuntimeError):
            continue
        if any(d.type == backend for d in prefs.devices):
            for device in prefs.devices:
                device.use = device.type == backend
            cycles.device = 'GPU'
            break
    cycles.samples = args.samples
    cycles.use_denoising = True
    cycles.use_adaptive_sampling = True
    cycles.adaptive_threshold = .045
    cycles.max_bounces = 5
    cycles.diffuse_bounces = 2
    cycles.glossy_bounces = 3
    cycles.transparent_max_bounces = 12 if emei else 32
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.view_settings.exposure = .42 if emei else .18
    scene.render.resolution_x = args.width
    scene.render.resolution_y = round(args.width * 9/16)
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 95
    scene.render.filepath = "//" + args.glb.stem + ".jpg"
    for screen in bpy.data.screens:
        for area in screen.areas:
            for space in area.spaces:
                # Do not store the workstation's home folder in the Shading
                # workspace file browser, even in the unused directory buffer.
                if space.type == 'FILE_BROWSER' and space.params:
                    space.params.directory = b"//" + b"./" * 250
                    space.params.directory = b"//"
            if area.type != "VIEW_3D":
                continue
            space = area.spaces.active
            space.clip_end = 60000
            space.clip_start = .08
            space.camera = scene.camera
            space.overlay.show_overlays = False
            space.region_3d.view_perspective = 'CAMERA'
            space.shading.type = 'MATERIAL'
            space.shading.use_scene_lights = True
            space.shading.use_scene_world = True


def main():
    args = options()
    scene, emei = load_model(args.glb)
    mountains(scene, emei, args.terrain)
    if emei:
        cloud_sea(scene)
    surface_details(emei)
    if not emei:
        changbai_details(scene)
    daylight(scene, emei)
    render_settings(scene, args, emei)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = scene.camera
    bpy.ops.file.pack_all()
    for image in bpy.data.images:
        if image.source == 'FILE' and not image.packed_file:
            raise RuntimeError("Texture not packed: " + image.name)
        if image.packed_file:
            suffix = '.jpg' if image.file_format == 'JPEG' else '.png'
            image.filepath_raw = "//textures/" + image.name + suffix
            for entry in image.packed_files:
                entry.filepath = image.filepath_raw
    if not args.preview_only:
        bpy.context.preferences.filepaths.save_version = 0
        bpy.ops.wm.save_as_mainfile(filepath=str((args.out / args.glb.name).with_suffix('.blend').resolve()),
                                    compress=True, relative_remap=False)
    scene.render.filepath = str((args.out / args.glb.name).with_suffix('.jpg').resolve())
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    main()
