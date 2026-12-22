# Test fixtures

## photo.heic

A real HEIC photo (HEVC in a HEIF container, major brand `heic`), 480 × 360 pixels, about 2.4 KB. It carries
EXIF with orientation 6, camera make "TestCam" and GPS coordinates (25°12'30"N, 55°16'10"E), like an iPhone
photo. Used by tests/media-ui.cjs (HEIC detection and message) and tests/browser-media.mjs (what a real
Edge or Chrome does with it).

Made with Pillow and pillow-heif (libheif + x265):

```python
from PIL import Image, ImageDraw
import pillow_heif
pillow_heif.register_heif_opener()
im = Image.new('RGB', (480, 360), (30, 120, 200))
d = ImageDraw.Draw(im)
d.rectangle([0, 0, 120, 360], fill=(220, 40, 40))
d.ellipse([200, 100, 360, 260], fill=(250, 220, 40))
exif = Image.Exif()
exif[0x0112] = 6
exif[0x010F] = 'TestCam'
exif[0x8825] = {1: 'N', 2: (25.0, 12.0, 30.0), 3: 'E', 4: (55.0, 16.0, 10.0)}
im.save('photo.heic', format='HEIF', quality=40, exif=exif.tobytes())
```
