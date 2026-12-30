"""Reads the machine lines (MRZ) of a passport photo on this computer: no internet, no language model, nothing is saved.
Engine: RapidOCR (its models come inside the pip package). Parsing and check digits follow ICAO 9303 TD3 (2 lines of 44 characters).
The parsing part is the same as in the notebook (section 12). Never log what is read here: it is personal data."""
import io
import time
import sys
import ctypes
import re
import threading
from datetime import date

import cv2
import numpy as np
from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = 60_000_000  # a bigger picture is refused, not opened

_WEIGHTS = (7, 3, 1)


def _char_value(c):
    if c == "<":
        return 0
    if c.isdigit():
        return int(c)
    if "A" <= c <= "Z":
        return ord(c) - 55
    raise ValueError(c)


def mrz_check_digit(data: str) -> int:
    return sum(_char_value(c) * _WEIGHTS[i % 3] for i, c in enumerate(data)) % 10


def _cd_ok(data, cd):
    try:
        return cd.isdigit() and mrz_check_digit(data) == int(cd)
    except ValueError:
        return False


def _yymmdd_to_date(s, kind):
    """kind='birth': 19YY if 20YY would be in the future. kind='expiry': always 20YY."""
    if len(s) != 6 or not s.isdigit():
        return None
    yy, mm, dd = int(s[:2]), int(s[2:4]), int(s[4:])
    try:
        if kind == "expiry":
            return date(2000 + yy, mm, dd)
        d = date(2000 + yy, mm, dd)
        return d if d <= date.today() else date(1900 + yy, mm, dd)
    except ValueError:
        return None


def parse_td3(line1: str, line2: str) -> dict:
    """Parse 2 TD3 lines (44 chars each) and test the check digits."""
    surname_f, _, given_f = line1[5:44].partition("<<")
    surname = " ".join(p for p in surname_f.split("<") if p)
    words = [p for p in given_f.split("<") if p]
    while words and len(words[-1]) == 1:  # a lone letter at the end is a filler read as K: no name is better than a wrong one
        words.pop()
    given = " ".join(words)
    number, birth, expiry = line2[0:9], line2[13:19], line2[21:27]
    optional = line2[28:42]
    composite = line2[0:10] + line2[13:20] + line2[21:43]
    checks = {
        "passport_no": _cd_ok(number, line2[9]),
        "birth_date": _cd_ok(birth, line2[19]),
        "expiry": _cd_ok(expiry, line2[27]),
        "optional": (optional.strip("<") == "" and line2[42] in "<0") or _cd_ok(optional, line2[42]),
        "composite": _cd_ok(composite, line2[43]),
    }
    return {
        "doc_code": line1[0:2].replace("<", ""), "issuing_country": line1[2:5].replace("<", ""),
        "surname": surname, "given_names": given,
        "passport_no": number.replace("<", ""), "nationality": line2[10:13].replace("<", ""),
        "birth": _yymmdd_to_date(birth, "birth"), "sex": line2[20].replace("<", ""),
        "expiry": _yymmdd_to_date(expiry, "expiry"), "checks": checks,
    }


# --- OCR text clean-up -------------------------------------------------------
_TO_DIGIT = str.maketrans({"O": "0", "Q": "0", "D": "0", "U": "0", "I": "1", "L": "1", "Z": "2",
                           "S": "5", "B": "8", "G": "6", "T": "7", "<": "0"})
_TO_ALPHA = str.maketrans({"0": "O", "1": "I", "2": "Z", "5": "S", "8": "B", "6": "G", "7": "T"})


def _norm(t):
    t = t.upper().replace(" ", "").replace("«", "<<").replace("‹", "<").replace("(", "<").replace("[", "<")
    t = t.replace("{", "<").replace("K<<", "K<<")
    return re.sub(r"[^A-Z0-9<]", "", t)


def _fit44(s):
    return (s + "<" * 44)[:44]


def _fix_line2(l2):
    """Fix letter/digit confusion by position (digits where ICAO says digits)."""
    l2 = list(_fit44(l2))
    digit_pos = [9, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 24, 25, 26, 27, 43]
    for i in digit_pos:
        l2[i] = l2[i].translate(_TO_DIGIT)
    for i in (10, 11, 12):          # nationality = letters
        l2[i] = l2[i].translate(_TO_ALPHA)
    if l2[20] not in "MF<":
        l2[20] = {"H": "M", "N": "M", "E": "F", "P": "F"}.get(l2[20], "<")
    return "".join(l2)


def _fix_line1(l1):
    l1 = _fit44(l1)
    if not l1.startswith("P"):
        l1 = "P" + l1[1:]
    head = l1[:5]
    names = l1[5:].translate(_TO_ALPHA)   # names have no digits
    return head[:2] + head[2:5].translate(_TO_ALPHA) + names


# Country codes a real passport can carry: ISO 3166 and the extra ones of ICAO 9303. A sample passport uses another one, such as UTO (Utopia).
_COUNTRIES = set("""ABW AFG AGO AIA ALA ALB AND ARE ARG ARM ASM ATA ATF ATG AUS AUT AZE BDI BEL BEN BES BFA BGD BGR BHR BHS BIH BLM BLR BLZ BMU BOL BRA BRB BRN BTN
BVT BWA CAF CAN CCK CHE CHL CHN CIV CMR COD COG COK COL COM CPV CRI CUB CUW CXR CYM CYP CZE DEU DJI DMA DNK DOM DZA ECU EGY ERI ESH ESP EST ETH FIN FJI FLK FRA FRO FSM
GAB GBR GEO GGY GHA GIB GIN GLP GMB GNB GNQ GRC GRD GRL GTM GUF GUM GUY HKG HMD HND HRV HTI HUN IDN IMN IND IOT IRL IRN IRQ ISL ISR ITA JAM JEY JOR JPN KAZ KEN KGZ KHM
KIR KNA KOR KWT LAO LBN LBR LBY LCA LIE LKA LSO LTU LUX LVA MAC MAF MAR MCO MDA MDG MDV MEX MHL MKD MLI MLT MMR MNE MNG MNP MOZ MRT MSR MTQ MUS MWI MYS MYT NAM NCL NER
NFK NGA NIC NIU NLD NOR NPL NRU NZL OMN PAK PAN PCN PER PHL PLW PNG POL PRI PRK PRT PRY PSE PYF QAT REU ROU RUS RWA SAU SDN SEN SGP SGS SHN SJM SLB SLE SLV SMR SOM SPM
SRB SSD STP SUR SVK SVN SWE SWZ SXM SYC SYR TCA TCD TGO THA TJK TKL TKM TLS TON TTO TUN TUR TUV TWN TZA UGA UKR UMI URY USA UZB VAT VCT VEN VGB VIR VNM VUT WLF WSM YEM
ZAF ZMB ZWE D RKS EUE UNO UNA UNK XBA XCC XCE XCO XEC XIM XMP XOM XPO XXA XXB XXC XXX GBD GBN GBO GBP GBS""".split())


def is_specimen(p):
    """A sample passport, by its country code. It must be unknown in both lines, so one letter read wrong does not turn a real passport into a sample.
    This says nothing about a forged passport."""
    code = p["issuing_country"]
    return len(code) == 3 and code not in _COUNTRIES and p["nationality"] not in _COUNTRIES


_ENGINES = {}
_LOCK = threading.Lock()


def _be_polite():
    cv2.setNumThreads(2)
    if sys.platform == "win32":
        k = ctypes.WinDLL("kernel32")
        k.GetCurrentProcess.restype = ctypes.c_void_p
        k.SetPriorityClass(ctypes.c_void_p(k.GetCurrentProcess()), 0x4000)  # BELOW_NORMAL


def _text_direction(img):
    """None when there is no line of text at all, else the angles worth trying: lines across the picture, or down it."""
    small = img.copy()
    small.thumbnail((1000, 1000))
    boxes, _ = _ocr_engine().text_det(np.array(small))
    sides = [] if boxes is None else [(abs(b[1][0] - b[0][0]) + abs(b[2][0] - b[3][0]), abs(b[3][1] - b[0][1]) + abs(b[2][1] - b[1][1])) for b in boxes]
    lines = [(w, h) for w, h in sides if max(w, h) > 5 * max(1, min(w, h))]
    if not lines:
        return None
    w, h = max(lines, key=max)  # the passport lines are the longest
    return (0, 180) if w > h else (90, 270)


def _ocr_engine(careful=False):
    """Two settings of the same models. Fast looks for the text on a 640-pixel copy and reads it from the full picture (about 3 times quicker);
    careful looks on the full picture. Two threads and a lower priority, so the website and the rest of the computer stay quick."""
    with _LOCK:
        if careful not in _ENGINES:
            from rapidocr_onnxruntime import RapidOCR
            _be_polite()

            class LongLines(RapidOCR):
                """Reads only the 6 longest lines of text: the two passport lines are the longest on the page. A page of a letter, or a photo
                turned on its side, is then rejected quickly."""
                def auto_text_det(self, img):
                    boxes, seconds = super().auto_text_det(img)
                    if boxes is None:
                        return None, 0.0
                    length = [np.linalg.norm(b[0] - b[1]) / max(1.0, np.linalg.norm(b[0] - b[3])) for b in boxes]
                    keep = sorted(sorted(range(len(boxes)), key=lambda i: -length[i])[:6])
                    boxes = [boxes[i] for i in keep if length[i] > 4]
                    return (boxes, seconds) if boxes else (None, 0.0)

            small = {} if careful else {"det_limit_side_len": 640, "det_limit_type": "max"}
            _ENGINES[careful] = LongLines(rec_batch_num=1, intra_op_num_threads=2, **small)
    return _ENGINES[careful]


def _ocr_rows(img_np, careful=False):
    """Run OCR, then merge boxes on the same text row (MRZ is sometimes split)."""
    res, _ = _ocr_engine(careful)(img_np)
    items = []
    for box, text, conf in (res or []):
        ys = [p[1] for p in box]; xs = [p[0] for p in box]
        items.append(((min(ys) + max(ys)) / 2, min(xs), max(ys) - min(ys), text))
    items.sort()
    rows, cur = [], []
    for it in items:
        if cur and abs(it[0] - cur[-1][0]) > 0.6 * max(it[2], cur[-1][2]):
            rows.append(cur); cur = []
        cur.append(it)
    if cur:
        rows.append(cur)
    return [" ".join(t for *_, t in sorted(r, key=lambda z: z[1])) for r in rows]


_MRZ2 = re.compile(r"[A-Z0-9<]{9}[0-9O][A-Z0-9<]{3}[0-9O]{6}[0-9O][MFX<][0-9O]{6}[0-9O]")


def _find_mrz(rows):
    """Return (line1, line2) from OCR rows, even when a tilted photo gives them merged or in the wrong order."""
    cands = [_norm(r) for r in rows]
    l1 = l2 = None
    for c in cands:
        i = c.find("P<")
        m1 = re.match(r"P<[A-Z0-9<]{3}[A-Z<]*", c[i:]) if i >= 0 else None
        if l1 is None and m1 and "<<" in m1.group(0)[5:]:
            l1 = re.sub(r"(<<+)[A-Z]{1,2}$", r"\1", m1.group(0))[:44].ljust(44, "<")
        m2 = _MRZ2.search(c)
        if l2 is None and m2:
            l2 = c[m2.start():][:44].ljust(44, "<")
    if l1 and l2:
        return (l1, l2)
    long = [c for c in cands if len(c) >= 30 and (c.count("<") >= 2 or len(c) >= 40)]
    best = None
    for a, b in zip(long, long[1:]):
        if a.startswith("P") or "<<" in a:
            best = (a, b)
    if best is None and len(long) >= 2:
        best = (long[-2], long[-1])
    if l2 and (best is None or best[1] != l2):
        best = (l1 or (best[0] if best else "<" * 44), l2)
    return best


def _score(p):
    return sum(p["checks"][k] for k in KEY_CHECKS) * 10 + sum(p["checks"].values())


KEY_CHECKS = ("passport_no", "birth_date", "expiry")
TIME_LIMIT = 8  # seconds for one photo: no new try starts after it
DARK, BLUR = 80, 60.0  # limits from the notebook, measured on a 900-pixel copy
REASON = {"blur": "الصورة مهزوزة. ثبّت الموبايل وصوّر تاني.", "dark": "الصورة ضلمة. صوّر في إضاءة أحسن.",
          "digits": "في أرقام مش واضحة في السطرين اللي تحت. راجعها أو صوّر تاني."}


def _quality(img):
    small = img.copy()
    small.thumbnail((900, 900))
    g = cv2.cvtColor(np.array(small), cv2.COLOR_RGB2GRAY)
    if g.mean() < DARK:
        return "dark"
    return "blur" if cv2.Laplacian(g, cv2.CV_64F).var() < BLUR else "ok"


def _is_mrz(l1, l2):
    """Two long lines of a letter are not a passport: ask for the shape of a TD3 line and one good check digit, or many fillers."""
    if l1.startswith("V") or ((l1 + l2).count("<") < 4 and not _MRZ2.match(l2)):  # a visa, or plain text
        return False
    p = parse_td3(_fix_line1(l1), _fix_line2(l2))
    good = sum(p["checks"][k] for k in KEY_CHECKS)
    return good >= 2 or (good >= 1 and l1.startswith("P")) or (l1.startswith("P") and "<<" in l1 and (l1 + l2).count("<") >= 8)


def read_passport(data: bytes) -> dict:
    """The answer has the same fields as POST /ai/passport of the notebook. Raises ValueError when the file is not a picture.
    is_passport is False only when the photo is clear and has no passport lines. A dark or blurred photo with no lines can be a passport,
    so it stays True with quality_ok False and the reason."""
    try:
        img = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert("RGB")
    except Exception as e:  # Pillow raises many types for a broken file
        raise ValueError("not a picture") from e
    if max(img.size) > 2000:
        img.thumbnail((2000, 2000))
    best, best_angle, best_part = None, 0, True
    page = False  # a full page of ordinary text, such as a letter
    marks = False  # a '<' of passport lines was seen
    stop_at = time.perf_counter() + TIME_LIMIT

    def better(p):
        return best is None or (_score(p) >= 30, bool(p["given_names"]), _score(p)) > (_score(best) >= 30, bool(best["given_names"]), _score(best))

    def look(angles, careful, stretch=1.0, parts=(True, False)):
        nonlocal best, best_angle, best_part, marks, page
        for bottom in parts:  # the lines are at the bottom: try that part in every direction before the whole picture
            for angle in angles:
                if time.perf_counter() > stop_at:
                    return
                rot = img.rotate(angle, expand=True) if angle else img
                if stretch != 1:
                    rot = rot.resize((int(rot.width * stretch), rot.height))
                w, h = rot.size
                rows = _ocr_rows(np.array(rot.crop((0, int(h * 0.55), w, h)) if bottom else rot), careful)
                marks = marks or any(x.count("<") >= 3 for x in rows)
                page = page or not marks and sum(len(x) >= 20 for x in rows) >= 5
                found = _find_mrz(rows)
                if not found or not _is_mrz(*found):
                    continue
                p = parse_td3(_fix_line1(found[0]), _fix_line2(found[1]))
                if better(p):
                    best, best_angle, best_part = p, angle, bottom
                if _score(best) >= 30 and (best["given_names"] or stretch == 1):  # number, birth date and expiry date all agree with their check digits
                    return

    done = lambda: best is not None and _score(best) >= 30
    look((0,), False, parts=(True,))
    if not done():
        if marks:  # the passport lines are here, but not whole in this part
            look((0,), False, parts=(False,))
        angles = None if done() else _text_direction(img)
        if angles and angles[0] == 0:
            if not page:
                look((180,), False, parts=(True,))
            if not done() and not marks:
                look((0,), False, parts=(False,))  # the model turns upside-down lines itself
        elif angles:
            look(angles, False, parts=(True,))
            if not done():
                look(angles, False, parts=(False,))
    if best is not None and (_score(best) < 30 or not best["given_names"]):
        look((best_angle,), False, 1.35, (best_part,))  # wider letters: the model drops one of two equal letters that touch (117 read as 17)
    if best is not None and _score(best) < 30 or best is None and marks:
        look((best_angle,), True)

    quality = _quality(img)
    if best is None:
        clear = quality == "ok"
        return {"is_passport": not clear, "quality_ok": False, "quality_issues": [] if clear else [REASON[quality]], "mrz_valid": False, "fields": {}}
    ok = all(best["checks"][k] for k in KEY_CHECKS)
    return {
        "specimen": is_specimen(best),
        "is_passport": True, "quality_ok": ok, "mrz_valid": ok,
        "quality_issues": [] if ok else [REASON["digits" if quality == "ok" else quality]],
        "fields": {"surname": best["surname"] or None, "given_names": best["given_names"] or None, "passport_no": best["passport_no"] or None,
                   "nationality": best["nationality"] or None, "sex": best["sex"] or None,
                   "birth_date": best["birth"].isoformat() if best["birth"] else None,
                   "expiry_date": best["expiry"].isoformat() if best["expiry"] else None},
    }
