# Draws the extra made-up pages the model trial marks (tools/model-trial/value.mjs): four pages
# "done by hand" with known right, half-right, wrong and blank answers, and answers.json saying what a fair
# teacher would give each one. No child's work is in them.
#   HAND_FONT=<a handwriting .ttf> python3 tools/model-trial/pages/make.py <folder>     needs Pillow
import json, math, os, random, sys
from PIL import Image, ImageDraw, ImageFont
out = sys.argv[1] if len(sys.argv) > 1 else 'tools/model-trial/pages'
W, H = 1414, 2000
PRINT, BOLD = ('/usr/share/fonts/truetype/liberation/LiberationSans-%s.ttf' % n for n in ('Regular', 'Bold'))
HAND = os.environ['HAND_FONT']
rnd = random.Random(21)
def sheet(title):
    im = Image.new('RGB', (W, H), (250, 249, 246)); d = ImageDraw.Draw(im)
    for y in range(0, H, 4):                                   # a phone photo is never evenly lit
        s = int(12 * (y / H)); d.rectangle([0, y, W, y + 4], fill=(250 - s, 249 - s, 246 - s))
    d.text((90, 70), 'Polymath Learning Centre  (made-up worksheet)', font=ImageFont.truetype(PRINT, 24), fill=(90, 90, 90))
    d.text((90, 108), title, font=ImageFont.truetype(BOLD, 36), fill=(20, 20, 20))
    return im, d
def hand(im, x, y, text, size=42, colour=(62, 64, 78), gap=56):
    for li, l in enumerate(text.split('\n')):
        cx, cy = x + rnd.uniform(-4, 6), y + li * gap
        for ch in l:
            f = ImageFont.truetype(HAND, int(size * rnd.uniform(0.94, 1.07))); w = f.getlength(ch)
            if ch != ' ':
                t = Image.new('L', (int(w) + 30, size * 2 + 20), 0); ImageDraw.Draw(t).text((12, 6), ch, font=f, fill=235, stroke_width=rnd.choice([0, 0, 1]))
                t = t.rotate(rnd.uniform(-7, 5), resample=Image.BICUBIC); dy = rnd.uniform(-3, 3) + 2.5 * math.sin(cx / 90)
                im.paste(colour, (int(cx) - 12, int(cy + dy) - 6), t)
            cx += w * rnd.uniform(0.95, 1.05)
OK, HALF, NO, BLANK = ['correct'], ['partial'], ['wrong'], ['']
MOST = ['correct', 'partial']          # right idea, a slip or a missing word a strict teacher may take a mark for
NOT_FULL = ['partial', 'wrong']        # method marks are a matter of taste; full marks would be a mistake
# number, the printed question, what the child wrote (working, final answer), what a fair teacher gives
PAGES = {
 'plants': ('P5 Science: Plants and Electricity', [
  ('1', 'Which part of a plant takes in water from the soil?   ( 1 ) leaf   ( 2 ) root   ( 3 ) flower   [1]', '', '2', OK),
  ('2', 'Which object lets electricity pass through it?   ( 1 ) plastic ruler   ( 2 ) glass rod   ( 3 ) iron nail   [1]', '', '1', NO),
  ('3', 'Name the process by which green plants make their own food.   [1]', 'photosynthesis', '', OK),
  ('4(a)', 'A bulb does not light up when the switch in its circuit is open. Explain why.   [2]', 'There is a gap in the circuit when the switch is\nopen so electric current cannot flow to the bulb.', '', OK),
  ('4(b)', 'The switch is closed and one more battery is added in series. What happens to the\nbrightness of the bulb?   [1]', 'The bulb becomes dimmer.', '', NO),
  ('5', 'State two functions of the roots of a plant.   [2]', 'They absorb water from the soil.', '', HALF),
  ('6', 'Which gas do green plants take in to make food?   [1]', 'oxygen', '', NO),
  ('7', 'State one condition that seeds need to germinate.   [1]', '', '', BLANK)]),
 'heat': ('P5 Science: Heat, Light and Forces', [
  ('1', 'What is the unit of temperature?   ( 1 ) gram   ( 2 ) degree Celsius   ( 3 ) metre   [1]', '', '2', OK),
  ('2', 'An iron nail is brought near one pole of a magnet. What does the magnet do to the nail?   [1]', 'The magnet repels the nail.', '', NO),
  ('3(a)', 'A metal spoon is left in hot soup. Explain why the handle becomes hot.   [2]', 'Metal is a good conductor of heat. The spoon\ngained heat from the hot soup.', '', MOST),
  ('3(b)', 'Suggest a better material for the handle so that it does not get hot quickly.   [1]', 'plastic', '', OK),
  ('4', 'A torch shines on a thick book and a shadow forms on the wall. Explain why.   [2]', 'The room is dark so there is a shadow.', '', NO),
  ('5', 'Name the force that slows down a ball rolling on grass.   [1]', 'fricton', '', MOST),
  ('6', 'Name two objects that give out their own light.   [2]', 'the Sun and the Moon', '', HALF),
  ('7', 'An ice cube is taken out of the freezer. Does it gain heat or lose heat?   [1]', 'It loses heat.', '', NO)]),
 'fractions': ('P5 Mathematics: Fractions and Percentage', [
  ('1', 'Find the value of 3/4 + 1/6.   [2]', '9/12 + 2/12 = 11/12', '11/12', OK),
  ('2', 'Find 25% of 80.   [2]', '25/100 x 80 = 20', '20', OK),
  ('3', 'A triangle has a base of 12 cm and a height of 5 cm. Find its area.   [2]', '12 x 5 = 60', '60 cm2', NOT_FULL),
  ('4', '3 pens cost $4.20. What is the cost of 5 such pens?   [2]', '$4.20 / 3 = $1.40     $1.40 x 5 = $7.00', '$7.00', OK),
  ('5', 'Find the average of 12, 15 and 18.   [2]', '12 + 15 + 18 = 45     45 / 3 = 14', '14', NOT_FULL),
  ('6', 'Round 4 567 to the nearest hundred.   [1]', '', '4 500', NO),
  ('7', 'There are 240 children in a hall. 3/8 of them are girls. How many boys are there?   [3]', '3/8 x 240 = 90', '90', NOT_FULL),
  ('8', 'Write 0.35 as a percentage.   [1]', '', '35%', OK)]),
 'measures': ('P5 Mathematics: Measurement and Ratio', [
  ('1', 'Find the perimeter of a square of side 9 cm.   [2]', '4 x 9 = 36', '36 cm', OK),
  ('2', 'Find the value of 6.3 / 7  (6.3 divided by 7).   [1]', '', '0.9', OK),
  ('3', 'A train leaves at 9.45 a.m. and arrives at 1.10 p.m. How long is the journey?   [2]', '9.45 to 12.45 = 3 h     12.45 to 1.10 = 35 min', '3 h 35 min', NOT_FULL),
  ('4', 'A tank 20 cm long, 15 cm wide and 10 cm high is half filled with water.\nFind the volume of water.   [3]', '20 x 15 x 10 = 3000     3000 / 2 = 1500', '1500 cm3', OK),
  ('5', 'Write 15 : 35 in its simplest form.   [1]', '', '3 : 7', OK),
  ('6', 'Sam had $60. He spent 1/3 of it on a book and 1/4 of the remainder on a pen.\nHow much had he left?   [3]', '60 - 20 = 40     1/4 x 60 = 15     40 - 15 = 25', '$25', NOT_FULL),
  ('7', 'What is the value of the digit 6 in 365 214?   [1]', '', '6 000', NO),
  ('8', 'Two angles of a triangle are 50 degrees and 60 degrees. Find the third angle.   [2]', '180 - 50 - 60 = 80', '80 degrees', NOT_FULL)]),
}
answers = {}
for name, (title, rows) in PAGES.items():
    im, d = sheet(title); y = 190; step = (H - 250) // len(rows); answers[name] = {}
    for number, printed, work, final, fair in rows:
        f = ImageFont.truetype(PRINT, 27)
        for i, l in enumerate((number + '.  ' + printed).split('\n')): d.text((90, y + i * 38), l, font=f, fill=(25, 25, 25))
        top = y + 38 * (1 + printed.count('\n')) + 8
        if work: hand(im, 150, top, work)
        elif not final:
            d.line([130, top + 62, 1250, top + 62], fill=(120, 120, 120), width=2)
        if final:
            d.text((800, y + step - 78), 'Ans:  ____________________', font=f, fill=(25, 25, 25)); hand(im, 890, y + step - 104, final)
        answers[name][number] = fair; y += step
    im.save(out + '/' + name + '.jpg', quality=80)
json.dump(answers, open(out + '/answers.json', 'w'), indent=1)
