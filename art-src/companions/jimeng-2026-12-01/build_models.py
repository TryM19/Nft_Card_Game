"""将即梦定装图和三视图做成可随方向切换的动画 GLB。需要 Pillow、NumPy 和 SciPy。"""

import argparse
import io
import json
import math
import struct
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from scipy.ndimage import distance_transform_edt, gaussian_filter


HERE = Path(__file__).resolve().parent
# 每款的定装图、侧面和背面必须来自同一版即梦画稿。
ART_SOURCES = {"pebble": (HERE.with_name("jimeng-2026-12-02-pebble"), "pebble-hd.png")}
KINDS = {
    # 身高、待机周期、步态周期、主要特征的摆幅。
    "ember": (1.35, 3.0, 0.70, 0.060),
    "bubble": (1.32, 3.8, 0.89, 0.035),
    "pebble": (1.27, 5.2, 1.14, 0.029),
    "starfox": (1.38, 3.6, 0.73, 0.069),
}

# 实际画稿的双脚中心、头部中心、主次局部形变范围。坐标从左下角算起。
# 背面只驱动可见的后脑、尾巴、水帽或松枝。
LANDMARKS = {
    "ember": {
        "portrait": (0.52, (0.27, 0.58), (0.53, 0.91, 0.36, 0.22), (0.90, 0.54, 0.15, 0.26)),
        "front": (0.48, (0.46, 0.56), (0.57, 0.92, 0.32, 0.21), (0.90, 0.40, 0.14, 0.22)),
        "profile": (0.52, (0.30, 0.60), (0.54, 0.92, 0.35, 0.19), (0.90, 0.47, 0.15, 0.21)),
        "back": (0.56, (0.57, 0.64), (0.45, 0.92, 0.34, 0.21), (0.13, 0.45, 0.17, 0.22)),
    },
    "bubble": {
        "portrait": (0.48, (0.28, 0.65), (0.23, 0.46, 0.17, 0.14), (0.27, 0.91, 0.27, 0.13)),
        "front": (0.48, (0.48, 0.67), (0.49, 0.46, 0.21, 0.14), (0.39, 0.92, 0.31, 0.13)),
        "profile": (0.56, (0.37, 0.67), (0.14, 0.47, 0.18, 0.14), (0.45, 0.93, 0.30, 0.13)),
        "back": (0.40, (0.42, 0.70), (0.80, 0.15, 0.25, 0.15), (0.42, 0.94, 0.28, 0.12)),
    },
    "pebble": {
        "portrait": (0.50, (0.76, 0.52), (0.31, 0.87, 0.30, 0.15), (0.30, 0.29, 0.14, 0.16)),
        "front": (0.50, (0.51, 0.52), (0.32, 0.87, 0.24, 0.14), (0.10, 0.33, 0.13, 0.15)),
        "profile": (0.51, (0.15, 0.55), (0.56, 0.89, 0.19, 0.13), (0.45, 0.32, 0.14, 0.15)),
        "back": (0.50, (0.49, 0.57), (0.68, 0.87, 0.24, 0.15), (0.12, 0.33, 0.14, 0.16)),
    },
    "starfox": {
        "portrait": (0.57, (0.77, 0.51), (0.24, 0.75, 0.39, 0.31), (0.84, 0.79, 0.16, 0.16)),
        "front": (0.51, (0.52, 0.60), (0.44, 0.92, 0.25, 0.15), (0.83, 0.85, 0.17, 0.18)),
        "profile": (0.40, (0.25, 0.60), (0.81, 0.76, 0.24, 0.31), (0.40, 0.85, 0.16, 0.16)),
        "back": (0.36, (0.28, 0.61), (0.74, 0.72, 0.31, 0.35), (0.10, 0.82, 0.15, 0.17)),
    },
}


def trim_art(image):
    """裁切单只角色，余下六像素保留细毛，过滤零星的近透明噪点。"""
    if image.mode != "RGBA":
        raise ValueError("即梦原图缺少透明通道")
    x0, y0, x1, y1 = image.getchannel("A").point(lambda a: 255 if a >= 12 else 0).getbbox()
    return image.crop((x0 - 6, y0 - 6, x1 + 6, y1 + 6))


def read_turnaround(kind, art_dir, enhanced_name):
    """石灵的即梦超清图带白底，用同一画稿的原生透明度保住松针和石缝。"""
    with Image.open(art_dir / "turnarounds" / (kind + ".png")) as sheet:
        if enhanced_name is None:
            return sheet.copy()
        with Image.open(art_dir / "turnarounds" / enhanced_name) as enhanced:
            if sheet.mode != "RGBA" or enhanced.size != (sheet.width * 2, sheet.height * 2):
                raise ValueError("石灵超清图应和原始透明三视图对齐，宽高各为两倍")
            # Pillow 缩放 RGBA 时会先预乘透明度，让半透明松针保留原本的颜色。
            base = sheet.resize(enhanced.size, Image.Resampling.LANCZOS)
            alpha = base.getchannel("A")
            interior = alpha.filter(ImageFilter.MinFilter(3)).point(
                lambda opacity: min(255, max(0, (opacity - 236) * 15))
            )
            merged = Image.composite(enhanced.convert("RGB"), base.convert("RGB"), interior)
            merged.putalpha(alpha)
            return merged


def source_views(kind):
    """从真实的透明列缝分出正、侧、背；尾巴较长的星狐和横肩石灵均不能按三等分硬裁。"""
    art_dir, enhanced_name = ART_SOURCES.get(kind, (HERE, None))
    with Image.open(art_dir / "originals" / (kind + "-1.png")) as master:
        result = {"portrait": trim_art(master)}
    with read_turnaround(kind, art_dir, enhanced_name) as sheet:
        alpha = np.asarray(sheet.getchannel("A"))
        occupied = (alpha >= 28).sum(axis=0) >= 4
        edges = np.flatnonzero(np.diff(occupied.astype(int), prepend=0, append=0))
        bands = [(int(l), int(r)) for l, r in zip(edges[::2], edges[1::2]) if r - l > sheet.width * 0.13]
        if len(bands) != 3:
            raise ValueError(kind + " 未找到三只分离的角色轮廓")
        cuts = [0, (bands[0][1] + bands[1][0]) // 2, (bands[1][1] + bands[2][0]) // 2, sheet.width]
        for name, left, right in zip(("front", "profile", "back"), cuts, cuts[1:]):
            result[name] = trim_art(sheet.crop((left, 0, right, sheet.height)))
    return result


def foot_level(image, pivot):
    """在支撑脚附近找鞋底，尾毛或岩缝上的孤立像素不能把脚垫高。"""
    alpha = np.asarray(image.getchannel("A"))
    left, right = int((pivot - 0.15) * image.width), int((pivot + 0.15) * image.width)
    rows = np.flatnonzero((alpha[:, left:right] >= 100).sum(axis=1) >= 4)
    return 1 - rows[-1] / (image.height - 1)


def spot(u, v, x, y, rx, ry):
    """平滑衰减局部权重，保持特征与周围毛皮或岩石相连。"""
    return np.exp(-((u - x) / rx) ** 2 - ((v - y) / ry) ** 2)


def silhouette_mesh(image, kind, view, height, sole):
    """从实际透明轮廓取样，厚度在脸颊、躯干中心隆起，在脚底和毛尖收平。"""
    pivot, head, feature, follow = LANDMARKS[kind][view]
    width = height * image.width / image.height
    cells_y = 44
    cells_x = round(cells_y * width / height)
    u, v = np.meshgrid(np.linspace(0, 1, cells_x + 1), np.linspace(0, 1, cells_y + 1))
    alpha = np.asarray(image.getchannel("A"))
    px = np.rint(u * (image.width - 1)).astype(int)
    py = np.rint((1 - v) * (image.height - 1)).astype(int)
    depth = gaussian_filter(distance_transform_edt(alpha > 45), 5)[py, px] / image.height
    cheek = spot(u, v, *head, 0.24, 0.22)
    z = height * (0.15 + 0.045 * cheek) * np.sqrt(np.clip(depth / 0.17, 0, 1))
    z *= np.clip((v - sole) * 8, 0, 1)
    positions = np.stack(((u - pivot) * width, (v - sole) * height, z), axis=-1)
    uv = np.stack((u, 1 - v), axis=-1)
    triangles = []
    for row in range(cells_y):
        for col in range(cells_x):
            left, right = px[row, col], px[row, col + 1]
            top, bottom = py[row + 1, col], py[row, col]
            if not np.any(alpha[top:bottom + 1, left:right + 1] > 1):
                continue
            a = row * (cells_x + 1) + col
            b = a + cells_x + 1
            triangles.extend([(a, a + 1, b), (a + 1, b + 1, b)])
    used, indices = np.unique(np.array(triangles).ravel(), return_inverse=True)
    # 每种角色有自己的动作重心，脸部五官始终作为一个整体随头部移动。
    tip = spot(u, v, *feature)
    accent = spot(u, v, *follow)
    breath = np.clip(v * 2.5, 0, 1) * (0.5 + cheek * 0.5)
    heel = np.clip(1 - v / 0.32, 0, 1) ** 1.25
    stride = heel * np.tanh((u - pivot) * 13)
    strength = KINDS[kind][3]
    offsets = [
        (breath * 0.003, breath * 0.022, breath * 0.012),
        (tip * strength, tip * strength * 0.38, tip * strength * 0.44),
        (-accent * 0.024, accent * 0.034, accent * 0.015),
        (stride * 0.039, stride * 0.032, stride * 0.042),
    ]
    targets = [np.stack(offset, axis=-1).reshape(-1, 3)[used] for offset in offsets]
    return positions.reshape(-1, 3)[used], uv.reshape(-1, 2)[used], indices, targets


def write_model(kind):
    """每个 GLB 含四个可独立打开的场景，两条动作共用时钟和权重，转身时步态不断。"""
    sources = source_views(kind)
    typical_height = float(np.median([sources[v].height - 12 for v in ("front", "profile", "back")]))
    binary = bytearray()
    views, accessors = [], []

    def buffer_view(data, target=None):
        """按四字节对齐二进制数据，返回 glTF 缓冲片段。"""
        binary.extend(bytes((-len(binary)) % 4))
        entry = {"buffer": 0, "byteOffset": len(binary), "byteLength": len(data)}
        if target:
            entry["target"] = target
        views.append(entry)
        binary.extend(data)
        return len(views) - 1

    def accessor(values, shape, component=5126, target=None, bounds=False):
        """记录顶点、索引或动画通道；读写端都以小端序解释。"""
        array = np.asarray(values, dtype="<f4" if component == 5126 else "<u2")
        entry = {"bufferView": buffer_view(array.tobytes(), target), "componentType": component,
                 "count": len(array), "type": shape}
        if bounds:
            entry["min"] = np.atleast_1d(array.min(axis=0)).tolist()
            entry["max"] = np.atleast_1d(array.max(axis=0)).tolist()
        accessors.append(entry)
        return len(accessors) - 1

    scenes, nodes, meshes, materials, images, textures = [], [], [], [], [], []
    for index, (view, art) in enumerate(sources.items()):
        reference_height = art.height - 12 if view == "portrait" else typical_height
        height = KINDS[kind][0] * art.height / reference_height
        sole = foot_level(art, LANDMARKS[kind][view][0])
        art.thumbnail((936, 936), Image.Resampling.LANCZOS)
        positions, uv, indices, targets = silhouette_mesh(art, kind, view, height, sole)
        primitive = {
            "attributes": {"POSITION": accessor(positions, "VEC3", target=34962, bounds=True),
                           "TEXCOORD_0": accessor(uv, "VEC2", target=34962)},
            "indices": accessor(indices, "SCALAR", 5123, 34963),
            "material": index,
            "targets": [{"POSITION": accessor(offset, "VEC3", target=34962, bounds=True)} for offset in targets],
        }
        scenes.append({"name": view, "nodes": [index]})
        nodes.append({"name": kind if index == 0 else kind + "_" + view, "mesh": index})
        meshes.append({"primitives": [primitive], "weights": [0] * 4,
                       "extras": {"targetNames": ["breath", "signature", "follow", "step"]}})
        bitmap = io.BytesIO()
        art.save(bitmap, format="WEBP", quality=92, alpha_quality=100, method=6)
        images.append({"name": kind + "_" + view, "bufferView": buffer_view(bitmap.getvalue()), "mimeType": "image/webp"})
        textures.append({"sampler": 0, "extensions": {"EXT_texture_webp": {"source": index}}})
        materials.append({"alphaMode": "BLEND", "extensions": {"KHR_materials_unlit": {}},
                          "pbrMetallicRoughness": {"baseColorTexture": {"index": index}, "metallicFactor": 0, "roughnessFactor": 1}})
    animations = []
    for name, period in zip(("idle", "walk"), KINDS[kind][1:3]):
        phase = np.linspace(0, math.tau, 49)
        walking = name == "walk"
        weights = np.stack((np.sin(phase * (2 if walking else 1)),
                            np.sin(phase + 0.25) * (0.84 if walking else 0.70),
                            np.sin(phase * 2 - 0.4) * (0.85 if walking else 0.58),
                            np.sin(phase) * (1 if walking else 0)), axis=1)
        weights[-1] = weights[0]
        animations.append({"name": name, "samplers": [{"input": accessor(phase * period / math.tau, "SCALAR", bounds=True),
                           "output": accessor(weights.ravel(), "SCALAR"), "interpolation": "LINEAR"}],
                           "channels": [{"sampler": 0, "target": {"node": i, "path": "weights"}} for i in range(len(nodes))]})
    gltf = {
        "asset": {"version": "2.0", "generator": "Jimeng companion turnarounds"},
        "extensionsUsed": ["KHR_materials_unlit", "EXT_texture_webp"], "extensionsRequired": ["EXT_texture_webp"],
        "scene": 0, "scenes": scenes, "nodes": nodes, "meshes": meshes, "materials": materials,
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 33071, "wrapT": 33071}],
        "images": images, "textures": textures, "animations": animations, "accessors": accessors,
        "bufferViews": views, "buffers": [{"byteLength": len(binary)}],
    }
    metadata = json.dumps(gltf, separators=(",", ":")).encode()
    metadata += b" " * ((-len(metadata)) % 4)
    binary.extend(bytes((-len(binary)) % 4))
    payload = (struct.pack("<I4s", len(metadata), b"JSON") + metadata
               + struct.pack("<I4s", len(binary), b"BIN\0") + binary)
    output = HERE.parent / (kind + ".glb")
    data = struct.pack("<4sII", b"glTF", 2, 12 + len(payload)) + payload
    output.write_bytes(data)
    runtime = HERE.parents[2] / "client" / "src" / "assets" / "companions"
    runtime.mkdir(parents=True, exist_ok=True)
    (runtime / output.name).write_bytes(data)
    print(f"{kind}: {len(scenes)} views, {len(animations)} clips, {output.stat().st_size:,} bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--kind", choices=KINDS, help="只重建这一个角色，默认重建全部。")
    kind = parser.parse_args().kind
    for companion in ((kind,) if kind else KINDS):
        write_model(companion)
