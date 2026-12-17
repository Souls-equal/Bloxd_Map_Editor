"""Rebuild the complete 1x1 palette, offline, from pinned original artwork.

Requires Pillow (developer tooling only): python3 tools/build-block-colors.py [--check]
The checked-in manifest is the reviewed name-to-surface recipe, not a newer ID map.
"""
import argparse
import hashlib
import io
import json
import math
from pathlib import Path
import struct

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
FOLDER = ROOT / 'assets/block-colors'
START = '// BEGIN GENERATED TEXTURE AVERAGES\n'
END = '// END GENERATED TEXTURE AVERAGES'


def visible_mean(image):
    """Mean visible sRGB, with transparent black contributing no weight."""
    rgba = image.convert('RGBA')
    pixels = list(rgba.get_flattened_data() if hasattr(rgba, 'get_flattened_data') else rgba.getdata())
    alpha = sum(p[3] for p in pixels)
    if not alpha:
        return None  # Explicitly classified as no-art in the manifest, never sampled.
    return [sum(p[c] * p[3] for p in pixels) / alpha for c in range(3)]


def embedded_image(data, index):
    magic, version, size = struct.unpack_from('<4sII', data)
    assert magic == b'glTF' and version == 2 and size == len(data)
    length, kind = struct.unpack_from('<II', data, 12)
    assert kind == 0x4E4F534A
    model = json.loads(data[20:20 + length])
    offset = 20 + length
    bin_length, bin_kind = struct.unpack_from('<II', data, offset)
    assert bin_kind == 0x004E4942
    binary = data[offset + 8:offset + 8 + bin_length]
    image = model['images'][index]
    assert image['mimeType'] == 'image/png'
    view = model['bufferViews'][image['bufferView']]
    assert view['buffer'] == 0
    start = view.get('byteOffset', 0)
    return binary[start:start + view['byteLength']]


def calculate(manifest):
    means = {}
    for texture in manifest['textures']:
        data = (ROOT / texture['path']).read_bytes()
        assert len(data) == texture['bytes'], texture['name']
        assert hashlib.sha1(('blob ' + str(len(data)) + '\0').encode() + data).hexdigest() == texture['gitBlobSHA1'], texture['name']
        if 'embeddedImage' in texture:
            data = embedded_image(data, texture['embeddedImage'])
        means[texture['name']] = visible_mean(Image.open(io.BytesIO(data)))
    ids = json.loads((ROOT / 'nameToId.json').read_text())
    assert {str(i): name for name, i in ids.items()} == {i: b['name'] for i, b in manifest['blocks'].items()}
    referenced = {name for block in manifest['blocks'].values() for name, _ in block.get('samples', [])}
    referenced.update(block['invisibleTexture'] for block in manifest['blocks'].values() if 'invisibleTexture' in block)
    assert referenced == set(means), 'Unreferenced or missing artwork input'
    colors = {}
    for block_id, block in sorted(manifest['blocks'].items(), key=lambda pair: int(pair[0])):
        if 'samples' in block:
            samples = block['samples']
            assert samples and all(math.isfinite(w) and w > 0 for _, w in samples)
            total = sum(w for _, w in samples)
            rgb = [math.floor(sum(means[n][c] * w for n, w in samples) / total + 0.5) for c in range(3)]
        else:
            assert block['kind'] in ('no-art', 'definition-color')
            if 'invisibleTexture' in block:
                assert means[block['invisibleTexture']] is None
            rgb = block['rgb']
        assert len(rgb) == 3 and all(0 <= v <= 255 and isinstance(v, int) for v in rgb)
        colors[block_id] = (rgb[0] << 16) | (rgb[1] << 8) | rgb[2]
    return colors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    manifest = json.loads((FOLDER / 'manifest.json').read_text())
    colors = calculate(manifest)
    source = (ROOT / 'block_colors.js').read_text()
    before, rest = source.split(START)
    _, after = rest.split(END)
    table = 'const BC_SAMPLED = Object.freeze(' + json.dumps(colors, separators=(',', ':')) + ');\n'
    expected = before + START + table + END + after
    if args.check:
        assert source == expected, 'Palette is stale; run python3 tools/build-block-colors.py'
    else:
        (ROOT / 'block_colors.js').write_text(expected)
    print(f'{len(colors)} catalog IDs, {len(manifest["textures"])} verified artwork inputs; palette {"checked" if args.check else "generated"}')


if __name__ == '__main__':
    main()
