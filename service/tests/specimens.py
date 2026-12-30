"""Draws SPECIMEN passport pages (country UTO, the ICAO example state) to test the reader. Everything is SYNTHETIC; no face, no real name.
python tests/specimens.py   (from service/)   prints the time and how many were read correctly."""
import io
import random
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.mrz_reader import mrz_check_digit, read_passport  # noqa: E402

FIRST = ["AHMED", "OMAR", "KARIM", "HASSAN", "TAREK", "ADEL", "SAYED", "FATMA", "MONA", "SARA", "HEBA", "DINA", "NADIA", "SALMA", "ZEINAB", "YASMIN"]
LAST = ["ABDELRAHMAN", "ELSAYED", "HASSANEIN", "ABDALLAH", "SOLIMAN", "ELMASRY", "RAMADAN", "ZAKI", "SHAHIN", "MANSOUR", "GOMAA", "OTHMAN", "EID"]
FONTS = ["consola.ttf", "lucon.ttf", "cour.ttf", "DejaVuSansMono.ttf", "LiberationMono-Regular.ttf"]


def font(size, name=None):
    for f in ([name] if name else []) + FONTS:
        try:
            return ImageFont.truetype(f, size)
        except OSError:
            pass
    raise RuntimeError("no monospace font on this computer")


def person(rng):
    birth = date(1950, 1, 1) + timedelta(days=rng.randint(0, 365 * 55))
    return {"surname": rng.choice(LAST), "given_names": " ".join(rng.choice(FIRST) for _ in range(3)), "sex": rng.choice("MF"), "birth_date": birth.isoformat(),
            "expiry_date": (date(2028, 1, 1) + timedelta(days=rng.randint(0, 1800))).isoformat(), "passport_no": rng.choice("AB") + f"{rng.randint(0, 99999999):08d}"}


def mrz(p):
    def f(s, n):
        return (s.replace(" ", "<") + "<" * n)[:n]
    num, b, e = f(p["passport_no"], 9), p["birth_date"][2:].replace("-", ""), p["expiry_date"][2:].replace("-", "")
    part = f"{num}{mrz_check_digit(num)}UTO{b}{mrz_check_digit(b)}{p['sex']}{e}{mrz_check_digit(e)}{'<' * 15}"
    return f(f"P<UTO{p['surname']}<<{p['given_names']}", 44), part + str(mrz_check_digit(part[0:10] + part[13:20] + part[21:43]))


def page(p, name=None):
    img = Image.new("RGB", (1250, 880), (236, 240, 228))
    d = ImageDraw.Draw(img)
    for y in range(0, 880, 14):
        d.line([(0, y), (1250, y + 40)], fill=(222, 230, 214))
    d.rectangle((0, 0, 1250, 90), fill=(30, 70, 60))
    d.text((30, 22), "UTOPIA PASSPORT SPECIMEN", font=font(38), fill="white")
    d.rectangle((40, 130, 340, 510), fill=(190, 195, 200))
    for i, k in enumerate(("passport_no", "surname", "given_names", "birth_date", "sex", "expiry_date")):
        d.text((380, 130 + i * 70), k.upper(), font=font(18), fill=(70, 80, 70))
        d.text((380, 152 + i * 70), p[k], font=font(28), fill=(20, 20, 20))
    d.text((420, 560), "SPECIMEN", font=font(120), fill=(235, 170, 165))
    d.rectangle((0, 710, 1250, 880), fill=(250, 250, 245))
    size = 60  # as wide as the page allows
    while font(size, name).getlength("P" * 44) > 1190:
        size -= 1
    for y, line in zip((735, 800), mrz(p)):
        d.text((30, y), line, font=font(size, name), fill="black")
    return img


def phone(img, rng):
    """Like a phone photo: tilt, light, a little blur, JPEG."""
    img = img.rotate(rng.uniform(-4, 4), expand=True, fillcolor=(90, 90, 90))
    img = ImageEnhance.Brightness(img).enhance(rng.uniform(0.75, 1.2))
    return img.filter(ImageFilter.GaussianBlur(rng.uniform(0, 1.6)))


def jpg(img, q=80):
    b = io.BytesIO()
    img.save(b, "JPEG", quality=q)
    return b.getvalue()


KEYS = ("passport_no", "birth_date", "expiry_date", "sex")


def main():
    rng = random.Random(24)
    sets = {"scan": lambda i: i, "phone photo": lambda i: phone(i, rng), "sideways": lambda i: phone(i, rng).rotate(90, expand=True), "upside down": lambda i: i.rotate(180)}
    read_passport(jpg(page(person(rng))))  # the first call loads the model
    every = []
    for name, change in sets.items():
        people = [person(rng) for _ in range(20 if name in ("scan", "phone photo") else 5)]
        files = [jpg(change(page(p, FONTS[i % 3]))) for i, p in enumerate(people)]
        times, numbers, names, sure_wrong = [], 0, 0, 0
        for p, f in zip(people, files):
            t = time.perf_counter()
            r = read_passport(f)
            times.append(time.perf_counter() - t)
            good = all(r["fields"].get(k) == p[k] for k in KEYS)
            numbers += good
            names += all(r["fields"].get(k) == p[k] for k in ("surname", "given_names"))
            for k in ("surname", "given_names"):
                if r["fields"].get(k) != p[k]:
                    print(f"  {name}: {k} {p[k]!r} was read as {r['fields'].get(k)!r}")
            sure_wrong += r["mrz_valid"] and not good
        every += files
        print(f"{name}: numbers and dates {numbers}/{len(files)}, names {names}/{len(files)}, wrong but marked valid {sure_wrong}, "
              f"seconds each: average {sum(times) / len(times):.2f}, slowest {max(times):.2f}", flush=True)
    t = time.perf_counter()
    with ThreadPoolExecutor(2) as ex:  # the website sends two at a time
        list(ex.map(read_passport, every))
    t = time.perf_counter() - t
    print(f"batch of {len(every)}, two at a time: {t:.1f} s, {t / len(every):.2f} s each")
    letter = Image.new("RGB", (1000, 1400), "white")
    d = ImageDraw.Draw(letter)
    for i in range(20):
        d.text((60, 80 + i * 50), "SYNTHETIC LETTER LINE WITH ORDINARY WORDS 12345", font=font(26), fill="black")
    for name, f in {"letter": jpg(letter), "very blurred passport": jpg(page(person(rng)).filter(ImageFilter.GaussianBlur(8)))}.items():
        t = time.perf_counter()
        r = read_passport(f)
        print(f"{name}: is_passport {r['is_passport']}, reasons {len(r['quality_issues'])}, {time.perf_counter() - t:.2f} s")


if __name__ == "__main__":
    main()
