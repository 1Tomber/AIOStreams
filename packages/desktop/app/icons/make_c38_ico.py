"""Writes c38.ico and c38.png, the Windows app's icon.

    python3 make_c38_ico.py <c38 repo> <Inter ExtraBold .ttf> <folder with 64.png, 128.png and 256.png>

Needs Pillow and numpy. Up to 48 px it is c38.net's browser tab icon (portal/icons/favicons.py in the c38 repo): the
frame across the whole width with letters on whole pixels, as the taskbar and the title lists show it. From 64 px up it
is the Android app's: the glowing frame on a dark tile, drawn from c38.svg by a browser.
"""
import io
import pathlib
import struct
import sys

from PIL import Image

repo, font, large = pathlib.Path(sys.argv[1]), sys.argv[2], pathlib.Path(sys.argv[3])
sys.path.insert(0, str(repo / 'portal/icons'))
import favicons  # noqa: E402

# As favicons.SPECS: frame, border, letters in whole pixels.
favicons.SPECS.update({
    20: ((0, 4, 20, 12), 1, [('c', 2, 8, 4, 6), ('3', 7, 6, 5, 8), ('8', 13, 6, 5, 8)]),
    24: ((0, 5, 24, 14), 2, [('c', 3, 10, 5, 6), ('3', 9, 8, 5, 8), ('8', 15, 8, 6, 8)]),
    40: ((0, 9, 40, 22), 2, [('c', 5, 17, 8, 9), ('3', 15, 14, 9, 12), ('8', 26, 14, 9, 12)]),
})
images = [favicons.icon(size, font) for size in (16, 20, 24, 32, 40, 48)]
images += [Image.open(large / f'{size}.png').convert('RGBA') for size in (64, 128, 256)]

here = pathlib.Path(__file__).parent
images[-1].save(here / 'c38.png', optimize=True)
files = []
for image in images:
    out = io.BytesIO()
    image.save(out, 'PNG', optimize=True)
    files.append(out.getvalue())
at = 6 + 16 * len(files)
head = struct.pack('<HHH', 0, 1, len(files))
for image, data in zip(images, files):
    side = image.width % 256  # 256 is written as 0
    head += struct.pack('<BBBBHHII', side, side, 0, 0, 1, 32, len(data), at)
    at += len(data)
(here / 'c38.ico').write_bytes(head + b''.join(files))
