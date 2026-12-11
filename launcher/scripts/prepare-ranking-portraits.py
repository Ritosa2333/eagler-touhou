"""Crop original TH03 and TH075 portraits into private, 256 px ranking assets."""

from argparse import ArgumentParser
from hashlib import md5
from io import BytesIO
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request, urlopen

from PIL import Image


LAUNCHER = Path(__file__).resolve().parents[1]
# THBWiki file names and face crop (center x, center y, side) in competition ID order.
PORTRAITS = {
    "th03": ("梦时空", (
        ("博丽灵梦", 67, 70, 108),
        ("魅魔", 92, 92, 94),
        ("雾雨魔理沙", 90, 101, 100),
        ("爱莲", 97, 94, 96),
        ("小兔姬", 85, 78, 102),
        ("卡娜·安娜贝拉尔", 90, 66, 104),
        ("朝仓理香子", 108, 70, 104),
        ("北白河千百合", 90, 94, 105),
        ("冈崎梦美", 98, 59, 108),
    )),
    "th075": ("萃梦想", (
        ("博丽灵梦", 254, 150, 245),
        ("雾雨魔理沙", 230, 188, 233),
        ("十六夜咲夜", 152, 136, 182),
        ("爱丽丝·玛格特洛依德", 142, 101, 204),
        ("帕秋莉·诺蕾姬", 189, 110, 213),
        ("魂魄妖梦", 179, 202, 170),
        ("蕾米莉亚·斯卡蕾特", 203, 146, 211),
        ("西行寺幽幽子", 227, 143, 207),
        ("八云紫", 258, 166, 224),
        ("伊吹萃香", 220, 239, 247),
        ("红美铃", 208, 111, 211),
    )),
}


def portrait_url(name, work):
    filename = f"{name}（{work}立绘）.png"
    prefix = md5(filename.encode(), usedforsecurity=False).hexdigest()[:2]
    return f"https://upload.thbwiki.cc/{prefix[0]}/{prefix}/{quote(filename)}"


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--sources", type=Path, help="Use local th03-0.png, th075-0.png, ... instead of downloading originals.")
    parser.add_argument("--output", type=Path, default=LAUNCHER / "private-assets")
    args = parser.parse_args()
    for game, (work, portraits) in PORTRAITS.items():
        directory = args.output / f"{game}-portraits"
        directory.mkdir(parents=True, exist_ok=True)
        for character, (name, x, y, side) in enumerate(portraits):
            if args.sources:
                source = args.sources / f"{game}-{character}.png"
            else:
                request = Request(portrait_url(name, work), headers={"User-Agent": "Mozilla/5.0", "Referer": "https://thbwiki.cc/"})
                with urlopen(request, timeout=20) as response:
                    source = BytesIO(response.read())
            with Image.open(source) as original:
                left, top = x - side // 2, y - side // 2
                crop = original.convert("RGBA").crop((left, top, left + side, top + side))
                sampling = Image.Resampling.NEAREST if game == "th03" else Image.Resampling.LANCZOS
                crop.resize((256, 256), sampling).save(
                    directory / f"{character}.webp", lossless=game == "th03", quality=88, method=6,
                )


if __name__ == "__main__":
    main()
