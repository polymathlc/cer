# Draws the made-up worksheet the submit-for-marking live check hands in: two pages "done by
# hand" (wobbly letters, pencil grey) and the centre's answer key for them as a PDF.
#   python3 tools/submit-fixtures/make.py <folder>      HAND_FONT=<a handwriting .ttf> needs Pillow
import math, random, sys
from PIL import Image, ImageDraw, ImageFont
out = sys.argv[1] if len(sys.argv) > 1 else 'tools/submit-fixtures'
S = 1.0; W, H = 1414, 2000
PRINT, BOLD, HAND = '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf', None
import os
HAND = os.environ['HAND_FONT']
rnd = random.Random(7)
def sheet(title):
    im = Image.new('RGB', (W, H), (250, 249, 246)); d = ImageDraw.Draw(im)
    for y in range(0, H, 4):                                   # a phone photo is never evenly lit
        s = int(12 * (y / H)); d.rectangle([0, y, W, y + 4], fill=(250 - s, 249 - s, 246 - s))
    d.text((90, 70), 'Polymath Learning Centre  (made-up worksheet)', font=ImageFont.truetype(PRINT, 24), fill=(90, 90, 90))
    d.text((90, 108), title, font=ImageFont.truetype(BOLD, 36), fill=(20, 20, 20))
    return im, d
def printed(d, x, y, text, size=29, bold=False):
    for i, l in enumerate(text.split('\n')): d.text((x, y + i * int(size * 1.45)), l, font=ImageFont.truetype(BOLD if bold else PRINT, size), fill=(25, 25, 25))
def lines(d, x, y, w, n, gap=62):
    for i in range(n): d.line([x, y + i * gap, x + w, y + i * gap], fill=(120, 120, 120), width=2)
def hand(im, x, y, text, size=38, colour=(62, 64, 78), gap=62):
    """Writes line by line, every letter a little off; gives the box of all the writing."""
    box = [9e9, 9e9, 0, 0]
    for li, l in enumerate(text.split('\n')):
        cx, cy = x + rnd.uniform(-4, 6), y + li * gap
        for ch in l:
            f = ImageFont.truetype(HAND, int(size * rnd.uniform(0.94, 1.07))); w = f.getlength(ch)
            if ch != ' ':
                t = Image.new('L', (int(w) + 30, size * 2 + 20), 0); ImageDraw.Draw(t).text((12, 6), ch, font=f, fill=235, stroke_width=rnd.choice([0, 0, 1]))
                t = t.rotate(rnd.uniform(-7, 5), resample=Image.BICUBIC); dy = rnd.uniform(-3, 3) + 2.5 * math.sin(cx / 90)
                im.paste(colour, (int(cx) - 12, int(cy + dy) - 6), t)
                b = t.getbbox()
                if b: box = [min(box[0], cx - 12 + b[0]), min(box[1], cy + dy - 6 + b[1]), max(box[2], cx - 12 + b[2]), max(box[3], cy + dy - 6 + b[3])]
            cx += w * rnd.uniform(0.93, 1.03)
    return [round(v) for v in box]
truth = {}
def science(key):
    im, d = sheet('P5 Science: Water and its 3 States')
    A = (190, 30, 30) if key else (62, 64, 78); w = lambda *a, **k: hand(im, *a, colour=A, **k); t = {}
    printed(d, 90, 200, '1.  Water changes from a liquid to a gas during  ______________________ .   [1]')
    t['1'] = w(700, 176, 'evaporation' if key else 'evaporation')
    printed(d, 90, 290, '2.  At what temperature does pure ice melt?  ( 1 ) 0 \u00b0C   ( 2 ) 10 \u00b0C   ( 3 ) 100 \u00b0C      (        )   [1]', 27)
    t['2'] = w(1116, 270, '1' if key else '3')
    printed(d, 90, 400, '3.  Mei left a wet towel in the sun. After two hours the towel was dry.\n(a)  Explain why the towel became dry.   [2]')
    lines(d, 130, 560, 1150, 3)
    t['3(a)'] = w(140, 506, 'The water in the towel gained heat from the\nsurroundings (the Sun) and evaporated to\nbecome water vapour.' if key else 'The water in the towel dried up because\nthe sun was very hot.')
    printed(d, 90, 750, '(b)  Mei put the same towel in the shade. Would it take a longer or a shorter time to dry?\n      Give a reason.   [2]')
    lines(d, 130, 905, 1150, 3)
    t['3(b)'] = w(140, 851, 'Longer. The temperature is lower in the shade\nso the water gains heat more slowly and\nevaporates more slowly.' if key else 'It will take longer. It is cooler in the shade\nso the water evaporates more slowly.')
    printed(d, 90, 1100, '4.  Water droplets form on the outside of a cold can.\n(a)  Name this process.   [1]')
    lines(d, 130, 1255, 700, 1)
    t['4(a)'] = w(140, 1201, 'condensation' if key else 'condensasion')
    printed(d, 90, 1310, '(b)  Where did the water droplets come from?   [1]')
    lines(d, 130, 1425, 1150, 2)
    t['4(b)'] = w(140, 1371, 'From water vapour in the surrounding air.' if key else 'The water came out from inside the can.')
    printed(d, 90, 1550, '5.  State one way to make water evaporate faster, other than heating it.   [1]')
    lines(d, 130, 1680, 1150, 2)
    if key: w(140, 1626, 'Increase its exposed surface area / let wind\nblow over it.')
    else: t['5'] = [130, 1620, 1280, 1745]
    if not key: truth['science'] = t
    return im
def maths(key):
    im, d = sheet('P5 Mathematics: Ratio and Money')
    A = (190, 30, 30) if key else (62, 64, 78); w = lambda *a, **k: hand(im, *a, colour=A, **k); t = {}
    printed(d, 90, 200, '1.  Ali and Ben share 60 stickers in the ratio 2 : 3. How many stickers does Ben get?   [3]')
    t['1'] = w(150, 270, '2 + 3 = 5 units\n5 units = 60\n1 unit = 60 / 5 = 12\nBen = 3 x 12 = 36' if key else '2 + 3 = 5 units\n5 units = 60\n1 unit = 60 / 5 = 14\nBen = 3 x 14 = 42')
    printed(d, 760, 560, 'Ans:  ____________________')
    t['1 ans'] = w(880, 536, '36' if key else '42')
    printed(d, 90, 680, '2.  A pen costs $1.35. Find the cost of 4 such pens.   [2]')
    t['2'] = w(150, 750, '4 x $1.35 = $5.40')
    printed(d, 760, 880, 'Ans:  ____________________')
    t['2 ans'] = w(880, 856, '$5.40')
    printed(d, 90, 1000, '3.  A tank is 40 cm long, 25 cm wide and 30 cm high. Find its volume.   [2]')
    t['3'] = w(150, 1070, '40 x 25 x 30 = 30 000')
    printed(d, 760, 1200, 'Ans:  ____________________')
    t['3 ans'] = w(880, 1176, '30 000 cm3' if key else '30 000')
    printed(d, 90, 1320, '4.  Express 18 : 24 in its simplest form.   [1]')
    printed(d, 760, 1440, 'Ans:  ____________________')
    t['4'] = w(880, 1416, '3 : 4' if key else '9 : 12')
    if not key: truth['maths'] = t
    return im
p = [science(False), maths(False)]; rnd.seed(8); k = [science(True), maths(True)]
p[0].save(out + '/page-1.jpg', quality=82); p[1].save(out + '/page-2.jpg', quality=82)
k[0].save(out + '/key.pdf', save_all=True, append_images=k[1:], resolution=170, quality=70)
import json; json.dump(truth, open(out + '/truth.json', 'w'), indent=1)
