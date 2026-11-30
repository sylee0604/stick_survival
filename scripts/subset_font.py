"""UI에 실제로 쓰는 글자만 남겨 한글 폰트를 수 KB로 줄인다.
사용: python3 scripts/subset_font.py  (src/, index.html의 글자를 모아 src/assets/fonts/ 에 생성)
필요: pip install fonttools brotli"""
import pathlib, glob
from fontTools import subset

root = pathlib.Path(__file__).resolve().parent.parent
chars = set()
for f in [root / 'index.html', *root.glob('src/**/*.ts')]:
    chars |= set(f.read_text(encoding='utf-8'))
chars |= set(''.join(chr(c) for c in range(0x20, 0x7f)))
chars |= set('●○▸×…—·')
text = ''.join(sorted(chars))
src = root / 'node_modules/@fontsource/gaegu/files'
for w in ('400', '700'):
    for part in ('korean', 'latin'):
        inp = src / f'gaegu-{part}-{w}-normal.woff2'
        out = root / f'src/assets/fonts/gaegu-{part}-{w}.woff2'
        opts = subset.Options(); opts.flavor = 'woff2'; opts.layout_features = ['*']
        font = subset.load_font(str(inp), opts)
        s = subset.Subsetter(opts); s.populate(text=text); s.subset(font)
        subset.save_font(font, str(out), opts)
        print(out.name, out.stat().st_size)
