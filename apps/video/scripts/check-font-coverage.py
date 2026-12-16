"""ARCHA.64 K6: every letter of the 7 card languages must be in at least one font of each lettering style's stack (the stacks of apps/video/src/Card.tsx).
Needs fonttools + brotli (pip install fonttools brotli). Run: python apps/video/scripts/check-font-coverage.py  -> exit 1 and the missing letters on a gap."""
import glob, os, sys
from fontTools.ttLib import TTFont

FONTS = os.path.join(os.path.dirname(__file__), '..', 'public', 'fonts')
STACKS = {'classic': ['young-serif', 'noto-serif', 'noto-naskh'], 'script': ['pacifico', 'noto-serif', 'noto-naskh'], 'bold': ['alata', 'noto-sans', 'noto-sans-arabic']}
NEED = {
    'uz': "ABDEFGHIJKLMNOPQRSTUVXYZabdefghijklmnopqrstuvxyz'ʻʼ‘’,",
    'tr': 'ÇçĞğİıÖöŞşÜüÂâÎîÛû',
    'ru': 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдеёжзийклмнопрстуфхцчшщъыьэюя',
    'kk': 'ӘәҒғҚқҢңӨөҰұҮүҺһІі',
    'tg': 'ҒғӢӣҚқӮӯҲҳҶҷ',
    'ar': 'ابتثجحخدذرزسشصضطظعغفقكلمنهويىةءأإآؤئ،',
}
cmap = {os.path.basename(f)[:-6]: set(TTFont(f).getBestCmap()) for f in glob.glob(os.path.join(FONTS, '*.woff2'))}
bad = 0
for style, stack in STACKS.items():
    have = set().union(*(cmap[f] for f in stack))
    for lang, chars in NEED.items():
        miss = ''.join(c for c in chars if ord(c) not in have)
        print(f'{style:8}{lang}  {"MISSING " + miss if miss else "ok"}')
        bad += bool(miss)
sys.exit(1 if bad else 0)
