"""Developer regression tests for image sampling (requires Pillow)."""
import importlib.util
from pathlib import Path
import unittest
import sys

sys.dont_write_bytecode = True

from PIL import Image

spec = importlib.util.spec_from_file_location('build_block_colors', Path(__file__).resolve().parents[1] / 'tools/build-block-colors.py')
builder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)


class ColorSamplingTests(unittest.TestCase):
    def test_transparent_black_does_not_darken_cutouts(self):
        image = Image.new('RGBA', (3, 1))
        image.putdata([(0, 0, 0, 0), (200, 100, 50, 255), (200, 100, 50, 128)])
        self.assertEqual(builder.visible_mean(image), [200, 100, 50])

    def test_partial_alpha_contributes_proportionally(self):
        image = Image.new('RGBA', (2, 1))
        image.putdata([(255, 0, 0, 255), (0, 0, 255, 85)])
        self.assertEqual(builder.visible_mean(image), [191.25, 0, 63.75])

    def test_transparent_and_rgb_images(self):
        self.assertIsNone(builder.visible_mean(Image.new('RGBA', (2, 2))))
        self.assertEqual(builder.visible_mean(Image.new('RGB', (2, 2), (60, 80, 100))), [60, 80, 100])

    def test_face_weights_and_rounding(self):
        import tempfile
        import json
        old_root = builder.ROOT
        with tempfile.TemporaryDirectory() as directory:
            builder.ROOT = Path(directory)
            try:
                (builder.ROOT / 'nameToId.json').write_text(json.dumps({'Test': 10}))
                textures = []
                for name, color in [('side', (60, 0, 0)), ('top', (0, 120, 0)), ('bottom', (0, 0, 240))]:
                    path = builder.ROOT / (name + '.png')
                    Image.new('RGB', (1, 1), color).save(path)
                    data = path.read_bytes()
                    textures.append({'name': name, 'path': name + '.png', 'bytes': len(data), 'gitBlobSHA1': builder.hashlib.sha1(f'blob {len(data)}\0'.encode() + data).hexdigest()})
                manifest = {'textures': textures, 'blocks': {'10': {'name': 'Test', 'samples': [['side', 4], ['top', 1], ['bottom', 1]]}}}
                self.assertEqual(builder.calculate(manifest), {'10': 0x281428})
            finally:
                builder.ROOT = old_root


if __name__ == '__main__':
    unittest.main()
