"""Create the walkthrough's 135 synthetic inputs locally. No agent or training run."""

import io
import random

from modelloop import snapshot
from modelloop.config import VAR
from PIL import Image, ImageDraw


def lights(rng, count):
    images = []
    for i in range(count):
        channel = i % 3
        background = rng.randint(14, 48)
        image = Image.new("RGB", (32, 32), (background,) * 3)
        draw = ImageDraw.Draw(image)
        x, y = rng.randint(13, 19), rng.randint(13, 19)
        r = rng.randint(8, 13)
        color = [rng.randint(15, 68) for _ in range(3)]
        color[channel] = rng.randint(148, 252)
        if i % 13 == 4:
            color[channel] = rng.randint(70, 95)
        draw.ellipse(
            (x - r, y - r, x + r, y + r), fill=tuple(color), outline=(103, 102, 110)
        )
        draw.ellipse((x - 5, y - 6, x - 2, y - 3), fill=(241, 242, 243))
        png = io.BytesIO()
        image.save(png, format="PNG")
        images.append((png.getvalue(), f"color{channel}"))
    return images


if __name__ == "__main__":
    rng = random.Random(74)
    names = ("red", "green", "blue")
    dataset_id = snapshot.write(
        VAR,
        {"dataset": "Indicator lights"},
        [{"label_id": f"color{i}", "name": name} for i, name in enumerate(names)],
        {
            "train": lights(rng, 72),
            "val_select": lights(rng, 30),
            "val_watch": lights(rng, 18),
        },
        lights(rng, 15),
    )
    print(f"Indicator lights · {dataset_id}")
