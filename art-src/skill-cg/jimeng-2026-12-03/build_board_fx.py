"""从即梦原片与项目既有的即梦卡图提取棋盘小特效。只做裁切、抠像、缩放和原声音轨封装。"""

import io
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage


HERE = Path(__file__).resolve().parent
ART = HERE.parents[1]
OUT = ART.parent / "client/src/assets/skill-cg/board"
CELL = 256
ORDER = ("ignite", "molten-metal", "leaf-sword", "water-prison", "starfire", "loess")


def movie_frame(key, seconds):
    """解码即梦原片的指定一帧，不包含平台界面。"""
    data = subprocess.check_output([
        "ffmpeg", "-v", "error", "-ss", str(seconds), "-i", str(HERE / "originals" / (key + ".mp4")),
        "-map", "0:v:0", "-frames:v", "1", "-c:v", "png", "-f", "image2pipe", "pipe:1",
    ])
    return Image.open(io.BytesIO(data)).convert("RGB").resize((1152, 648), Image.Resampling.LANCZOS)


def portrait(name):
    """以三倍标注分辨率读取同名卡的即梦原画，保留细叶和火舌。"""
    return Image.open(ART / ("card-" + name + "-v1.png")).convert("RGB").resize((1080, 1440), Image.Resampling.LANCZOS)


def cut(image, polygon, color=None, angle=0):
    """用手工标出的轮廓和色差信息拆出真实像素，透明孔洞保留棋盘背景。"""
    mask = Image.new("L", image.size)
    ImageDraw.Draw(mask).polygon([(3*x, 3*y) for x, y in polygon], fill=255)
    alpha = np.asarray(mask, dtype=float) / 255
    if color:
        r, g, b = np.asarray(image, dtype=float).transpose(2, 0, 1)
        delta = {"fire": r - np.maximum(g * .94, b + 8), "gold": r - b,
                 "jade": g - r, "water": b - r, "leaf": np.minimum(g - b, g - r + 20)}[color]
        lo, hi = {"fire": (9, 42), "gold": (35, 70), "jade": (-1, 12),
                  "water": (-4, 16), "leaf": (14, 36)}[color]
        selected = np.clip((delta - lo) / (hi - lo), 0, 1)
        # 白热中心属于同一个火种，保留被彩色亮边围住的小高光。
        if color in ("fire", "gold", "jade"):
            solid = ndimage.binary_fill_holes((selected > .53) & (alpha > 0))
            selected = np.maximum(selected, solid.astype(float))
        alpha *= selected
    trim = Image.fromarray(np.uint8(alpha * 255)).filter(ImageFilter.GaussianBlur(.7))
    result = image.convert("RGBA")
    result.putalpha(trim)
    result = result.crop(trim.getbbox())
    if angle:
        result = result.rotate(angle, Image.Resampling.BICUBIC, expand=True)
        result = result.crop(result.getbbox())
    return result


def pieces():
    """每个技能分别选取飞行主体及受术纹样，坐标对应原片或原画的缩略标注。"""
    fire = portrait("fire-person")
    flame = cut(fire, [(61,258),(70,252),(76,268),(90,261),(105,278),(121,269),(130,294),(153,302),(169,315),(151,332),(126,332),(105,320),(87,309),(75,290)], "fire")
    stars = portrait("spark")
    star = cut(stars, [(102,156),(122,125),(146,113),(163,58),(194,117),(203,142),(240,161),(279,176),(299,210),(266,235),(238,258),(224,280),(180,301),(128,300),(82,285),(73,245),(98,217)], "fire")
    earth = portrait("earth")
    bud = cut(earth, [(140,127),(158,129),(165,112),(171,107),(181,129),(205,118),(211,127),(192,151),(176,159),(179,171),(171,174),(168,156),(150,148)], "leaf")
    soil = cut(earth, [(121,186),(140,181),(153,191),(159,202),(143,213),(126,210),(113,200)])
    metal = movie_frame("molten-metal", 2.49)
    gold_end = movie_frame("molten-metal", 4.35)
    droplet = cut(gold_end, [(164,174),(165,170),(171,165),(176,164),(181,166),(182,171),(179,177),(172,181),(167,180)], "gold")
    splash = cut(metal, [(73,57),(86,58),(101,27),(124,50),(151,72),(184,71),(214,34),(225,50),(233,29),(246,57),(264,70),(295,35),(316,29),(293,65),(319,70),(322,80),(292,83),(262,108),(245,129),(175,137),(139,127),(131,105),(103,88),(80,84)], "gold")
    leaves = movie_frame("leaf-sword", 2.55)
    sword = cut(leaves, [(91,140),(93,131),(120,124),(126,109),(133,108),(141,119),(212,102),(275,92),(327,92),(285,118),(210,131),(145,142),(142,151),(134,154),(127,141),(99,149)], "jade", -12)
    leaf_frame = movie_frame("leaf-sword", .70)
    leaf = cut(leaf_frame, [(140,28),(165,34),(207,36),(244,43),(275,55),(293,70),(298,83),(279,84),(256,82),(228,73),(195,60),(163,43)], "leaf")
    water = movie_frame("water-prison", 2.82)
    cage = cut(water, [(120,170),(117,146),(122,87),(127,59),(137,43),(157,27),(181,23),(198,26),(212,21),(228,24),(251,36),(268,56),(276,82),(277,158),(270,173),(230,179),(171,179),(131,176)], "water")
    water_end = movie_frame("water-prison", 4.35)
    bead = cut(water_end, [(187,95),(190,90),(195,87),(201,88),(206,92),(206,99),(203,104),(198,106),(192,103),(188,100)])
    return {"ignite": (flame, flame), "molten-metal": (droplet, splash), "leaf-sword": (sword, leaf),
            "water-prison": (bead, cage), "starfire": (star, star), "loess": (soil, bud)}


def build():
    """把每种技能的飞行与落点放入同一小图集。音频直接从即梦原片抽取。"""
    OUT.mkdir(parents=True, exist_ok=True)
    atlas = Image.new("RGBA", (CELL * len(ORDER), CELL * 2))
    images = pieces()
    for index, key in enumerate(ORDER):
        for row, tile in enumerate(images[key]):
            ratio = (CELL - 14) / max(tile.size)
            tile = tile.resize((max(1, round(tile.width * ratio)), max(1, round(tile.height * ratio))), Image.Resampling.LANCZOS)
            atlas.alpha_composite(tile, (index*CELL + (CELL-tile.width)//2, row*CELL + (CELL-tile.height)//2))
        original = HERE / "originals" / (key + ".mp4")
        if original.exists():
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(original), "-map", "0:a:0",
                            "-c:a", "copy", "-movflags", "+faststart", str(OUT / (key + ".m4a"))], check=True)
    atlas.save(OUT / "motifs.webp", lossless=True, method=6)


if __name__ == "__main__":
    build()
