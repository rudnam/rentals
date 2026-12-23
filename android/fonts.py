# Converts Inter (a variable font, e.g. inter-latin.woff2) into the static TTFs the
# app uses (core/designsystem/src/main/res/font): the three weights the app uses,
# since Android before 8 can't pick a weight from a variable font. Only Latin:
# other scripts (Japanese above all) come from the phone's own fonts. The website
# uses the system font, so the font file is given rather than taken from web/.
#
#   python3 -m venv /tmp/fonts && /tmp/fonts/bin/pip install fonttools brotli
#   /tmp/fonts/bin/python android/fonts.py path/to/inter-latin.woff2
import os
import sys

from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

if len(sys.argv) != 2:
    sys.exit("usage: fonts.py <Inter variable font>")
src = sys.argv[1]
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "core", "designsystem", "src", "main", "res", "font")
os.makedirs(out, exist_ok=True)

for weight, name in [(400, "inter_regular"), (500, "inter_medium"), (600, "inter_semibold")]:
    font = TTFont(src)
    where = {"wght": weight}
    if "opsz" in {a.axisTag for a in font["fvar"].axes}:
        where["opsz"] = 14
    static = instancer.instantiateVariableFont(font, where)
    static.flavor = None
    static.save(os.path.join(out, name + ".ttf"))
    print(name, weight)
