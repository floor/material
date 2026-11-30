"""Create deterministic photo-like landscape JPEGs with two identity bands."""
from io import BytesIO
from pathlib import Path
import math
import random
from PIL import Image, ImageChops, ImageDraw, ImageFilter

root = Path(__file__).parent / "assets"
root.mkdir(exist_ok=True)
levels = (36, 94, 152, 210)

def landscape(width, height, index):
    rng = random.Random(179700 + index)
    image = Image.new("RGB", (width, height))
    draw = ImageDraw.Draw(image)
    for y in range(height):
        f = y / height
        draw.line((0, y, width, y), fill=(int(70 + 125*f), int(112 + 101*f), int(167 + 51*f)))
    for layer in range(5):
        horizon = []
        phase = rng.uniform(0, 5)
        for x in range(0, width + 31, 30):
            h = .41 + layer*.105 + math.sin(x/width*math.pi*(2+layer)+phase)*.055
            h += math.sin(x/width*31+phase)*.023 + rng.uniform(-.018, .018)
            horizon.append((x, int(height*h)))
        draw.polygon(horizon + [(width, height), (0, height)], fill=(84-layer*8, 106-layer*4, 126-layer*13))
    for _ in range(320):
        x = rng.randrange(width)
        y = rng.randrange(height)
        if y < height*.15 or y > height*.77:
            length = rng.randrange(4, 56)
            tone = rng.randrange(36, 130)
            draw.line((x, y, x+length, y-length//3), fill=(tone+12, tone+9, tone), width=2)
    image = image.filter(ImageFilter.GaussianBlur(.6))
    grain = Image.frombytes("L", (width, height), rng.randbytes(width * height))
    grain = grain.point(lambda value: 52 + (value * 150 // 255)).convert("RGB")
    image = ImageChops.add(image, grain, offset=-127)
    draw = ImageDraw.Draw(image)
    colour = (levels[index // 16], levels[index // 4 % 4], levels[index % 4])
    for start, end in ((.24, .44), (.55, .76)):
        draw.rectangle((0, round(start * height), width, round(end * height)), fill=colour)
    return image

for name, width, height, desired in (("small",1600,1067,300_000),("large",3000,2000,1_500_000)):
    folder = root / name
    folder.mkdir(exist_ok=True)
    for index in range(24):
        image = landscape(width, height, index)
        best = None
        lo, hi = 1, 100
        while lo <= hi:
            quality = (lo + hi) // 2
            output = BytesIO()
            image.save(output, "JPEG", quality=quality, progressive=True, subsampling=0)
            data = output.getvalue()
            if best is None or abs(len(data)-desired) < abs(len(best)-desired):
                best = data
            if len(data) < desired:
                lo = quality + 1
            else:
                hi = quality - 1
        (folder / f"{index}.jpg").write_bytes(best)
    sizes = [item.stat().st_size for item in folder.glob("*.jpg")]
    print(name, width, height, min(sizes), max(sizes))

tiny = root / "tiny"
tiny.mkdir(exist_ok=True)
for source in (root / "small").glob("*.jpg"):
    image = Image.open(source)
    image.thumbnail((120, 80))
    image.save(tiny / source.name, "JPEG", quality=78)
