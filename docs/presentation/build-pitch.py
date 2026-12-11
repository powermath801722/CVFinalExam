"""Build the 10-slide pitch deck from the full deck.
Usage (after build-deck.js): python3 docs/presentation/build-pitch.py
Writes MicroScope-Pitch.pptx (speaker notes from pitch-script.json), MicroScope-Pitch.pdf (via LibreOffice) and pitch-transcript.md."""
import copy, json, re, subprocess, pathlib, shutil, tempfile
from pptx import Presentation
from pptx.util import Pt

D = pathlib.Path(__file__).resolve().parent
KEEP = [1, 2, 5, 7, 8, 9, 13, 15, 16, 17]            # full-deck slide numbers, in pitch order (17 becomes the single references slide)
RENUM = {1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 8: 7, 9: 8, 10: 9, 14: 10}   # full-deck citation -> pitch citation
TITLES = {9: 'Live demo: designed for a first-time user', 17: 'References'}
REFS = [
    '[1] Meijering E. Cell segmentation: 50 years down the road. IEEE Signal Process Mag. 2012;29(5):140–145. doi:10.1109/MSP.2012.2204190',
    '[2] Caicedo JC, et al. Nucleus segmentation across imaging experiments: the 2018 Data Science Bowl. Nat Methods. 2019;16(12):1247–1253. doi:10.1038/s41592-019-0612-7',
    '[3] Otsu N. A threshold selection method from gray-level histograms. IEEE Trans Syst Man Cybern. 1979;9(1):62–66. doi:10.1109/TSMC.1979.4310076',
    '[4] Vincent L, Soille P. Watersheds in digital spaces. IEEE TPAMI. 1991;13(6):583–598. doi:10.1109/34.87344',
    '[5] Meyer F. Topographic distance and watershed lines. Signal Processing. 1994;38(1):113–125. doi:10.1016/0165-1684(94)90060-4',
    '[6] Gonzalez RC, Woods RE. Digital Image Processing. 4th ed. Pearson; 2018. ISBN 978-0-13-335672-4',
    '[7] Lehmussola A, et al. Computational framework for simulating fluorescence microscope images with cell populations. IEEE Trans Med Imaging. 2007;26(7):1010–1016. doi:10.1109/TMI.2007.896925',
    '[8] Dice LR. Measures of the amount of ecologic association between species. Ecology. 1945;26(3):297–302. doi:10.2307/1932409',
    '[9] Maier-Hein L, et al. Metrics reloaded: recommendations for image analysis validation. Nat Methods. 2024;21(2):195–212. doi:10.1038/s41592-023-02151-z',
    '[10] Waters JC. Accuracy and precision in quantitative fluorescence microscopy. J Cell Biol. 2009;185(7):1135–1148. doi:10.1083/jcb.200903097',
    'Course: Lee E. The Browser Is the Computer (CAI 2840 masterclass). Software: OpenCV 4.12.0 / OpenCV.js (Apache-2.0); Claude Code (Anthropic), AI coding agent.',
    'This project: https://cvfinal-microscope.netlify.app · https://github.com/powermath801722/CVFinalExam',
]

script = json.loads((D / 'pitch-script.json').read_text())
prs = Presentation(D / 'MicroScope-Research-Lab.pptx')
ids = prs.slides._sldIdLst
items = list(ids)
for i, el in enumerate(items, start=1):          # drop slides not in the pitch
    if i not in KEEP:
        prs.part.drop_rel(el.rId); ids.remove(el)

cite = re.compile(r'\[(\d+)\]')
for k, (slide, num) in enumerate(zip(prs.slides, KEEP)):
    for shape in slide.shapes:
        if not shape.has_text_frame: continue
        if num == 17 and shape.name.startswith('refs-') and not shape.name.startswith('refs-note'):
            tf = shape.text_frame; first = tf.paragraphs[0]
            for p in tf.paragraphs[1:]: p._p.getparent().remove(p._p)
            for r in first.runs[1:]: r._r.getparent().remove(r._r)
            first.runs[0].text = REFS[0]
            for line in REFS[1:]:
                np_ = copy.deepcopy(first._p); tf._txBody.append(np_)
                tf.paragraphs[-1].runs[0].text = line
            for p in tf.paragraphs:
                for r in p.runs: r.font.size = Pt(12.5)
                p.space_after = Pt(6)
            continue
        for p in shape.text_frame.paragraphs:
            for r in p.runs:
                r.text = cite.sub(lambda m: f'[{RENUM[int(m.group(1))]}]' if num != 17 else m.group(0), r.text)
        if num in TITLES and shape.is_placeholder and shape.placeholder_format.type is not None and 'TITLE' in str(shape.placeholder_format.type):
            shape.text_frame.paragraphs[0].runs[0].text = TITLES[num]
            for r in shape.text_frame.paragraphs[0].runs[1:]: r.text = ''
    slide.notes_slide.notes_text_frame.text = script[k][1]

out = D / 'MicroScope-Pitch.pptx'
prs.save(out)
with tempfile.TemporaryDirectory() as t:
    subprocess.run(['soffice', '--headless', '--convert-to', 'pdf', '--outdir', t, str(out)], check=True, capture_output=True)
    shutil.copy(pathlib.Path(t) / 'MicroScope-Pitch.pdf', D / 'MicroScope-Pitch.pdf')

wpm = 140
rows = [(i + 1, h, x, round(len(re.sub(r'\[Demo[^\]]*\]', '', x).split()) / wpm * 60)) for i, (h, x) in enumerate(script)]
total = sum(r[3] for r in rows[:9])
md = ['# MicroScope Research Lab: 7-minute pitch transcript', '',
      'Jacob Ignatius Lain · CAI 2840 Introduction to Computer Vision · presented December 12, 2026', '',
      f'Spoken text: about {total // 60}:{total % 60:02d} at {wpm} words per minute, leaving about {(420 - total) // 60}:{(420 - total) % 60:02d} for the live demo on slide 6 within 7 minutes. Slides: `docs/presentation/MicroScope-Pitch.pdf` (the same text is in the speaker notes of `MicroScope-Pitch.pptx`).', '']
for i, h, x, s in rows:
    md += [f'## Slide {i}: {h}  (~{s // 60}:{s % 60:02d})', '', x, '']
(D / 'pitch-transcript.md').write_text('\n'.join(md))
print('wrote', out, D / 'MicroScope-Pitch.pdf', D / 'pitch-transcript.md')
