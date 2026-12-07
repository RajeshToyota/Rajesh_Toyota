#!/usr/bin/env python3
"""Model photos, colour photos and brochure links for the public website (rajeshmotors.in).

Sources, as used on rajeshtoyota.com (Toyota's dealer platform):
  - model photo: the brochure-page image, dealer.toyotabharat.com/dealerV11/images/models/brochure/<id>.jpg
  - colour photos: each model's showroom page on www.toyotabharat.com (static*.toyotabharat.com)
  - brochures: linked, not copied (www.toyotabharat.com/documents/brochures/...)

Writes web/src/site/media.ts. By default the site shows the images from Toyota's servers, as
rajeshtoyota.com does. With --download, copies them to web/public/cars/<slug>/ (resized webp) and
points media.ts at the copies instead; only do that if the dealership is allowed to re-host them.
Re-run when Toyota changes a model's colours or brochure:  python3 scripts/site/fetch_toyota_media.py
"""
import io
import json
import os
import re
import sys
import time
import urllib.request


ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
PUBLIC = os.path.join(ROOT, "web", "public", "cars")
MEDIA_TS = os.path.join(ROOT, "web", "src", "site", "media.ts")

S3 = "https://static3.toyotabharat.com/images/showroom"
S1 = "https://static.toyotabharat.com/images/showroom"
DOCS = "https://www.toyotabharat.com/documents/brochures"
DEALER_IMG = "https://dealer.toyotabharat.com/dealerV11/images/models/brochure"

# slug (web/src/site/models.ts) -> brochure-page model id, brochures, colours (name, image)
MODELS = {
    "glanza": dict(id=140, brochure=f"{DOCS}/e-brochure-glanza.pdf", accessories=f"{DOCS}/accessories-brochure-glanza.pdf", colours=[
        ("Sportin Red", f"{S3}/glanza-v3/colors/opulent_red_2000x1138px.webp"),
        ("Cafe White", f"{S3}/glanza-v3/colors/arctic_white_2000x1138px.webp"),
        ("Bluish Black", f"{S3}/glanza-v3/colors/bluish_black_2000x1138px.webp"),
        ("Digital Teal Green", f"{S3}/glanza-v3/colors/digital_teal_2000x1138px.webp"),
        ("Gaming Grey", f"{S3}/glanza-v3/colors/grandeur_grey_2000x1138px.webp"),
        ("Insta Blue", f"{S3}/glanza-v3/colors/midnight_blue_2000x1138px.webp"),
        ("Enticing Silver", f"{S3}/glanza-v3/colors/splendid_silver_2000x1138px.webp"),
    ]),
    "urban-cruiser-taisor": dict(id=145, brochure=f"{DOCS}/urban-cruiser-taisor/e-brochure-uc-taisor.pdf",
                                 accessories=f"{DOCS}/urban-cruiser-taisor/acc-brochure-urbancruiser-taisor.pdf", colours=[
        (name, f"{S3}/d27/colors/D27_{file}_All_color_1920x625px.webp") for name, file in [
            ("Lucent Orange", "Lucent_Orange"), ("Cafe White", "Cafe_white"), ("Enticing Silver", "Enticing_silver"),
            ("Gaming Grey", "Gaming_grey"), ("Sportin Red", "Sportin_red"), ("Bluish Black", "Blueish_Black"),
            ("Sportin Red with Midnight Black", "Sportin_red_dualtone"),
            ("Enticing Silver with Midnight Black", "Enticing_silver_dual_tone"),
            ("Cafe White with Midnight Black", "Cafe_white_dual_tone"),
        ]
    ]),
    "urban-cruiser-hyryder": dict(id=141, brochure=f"{DOCS}/e-brochure-urbancruiser-hyryder.pdf", accessories=f"{DOCS}/hyryder-accessories-brochure.pdf", colours=[
        (n, f"{S1}/urbancruiser-hyryder/colors/{f}.webp") for n, f in [
            ("Cafe White", "cafe-white"), ("Enticing Silver", "enticing-silver"), ("Gaming Grey", "gaming-grey"),
            ("Midnight Black", "midnight-black"), ("Cave Black", "cave-black"), ("Speedy Blue", "speedy-blue"),
            ("Sportin Red", "sporting-red"), ("Cafe White with Midnight Black", "cafe-white-midnight-black"),
            ("Enticing Silver with Midnight Black", "enticing-silver-midnight"),
            ("Speedy Blue with Midnight Black", "speedy-blue-midnight-black"),
            ("Sportin Red with Midnight Black", "sporting-red-midnight-black"),
        ]
    ]),
    "urban-cruiser-ebella": dict(id=146, brochure=f"{DOCS}/e-brochure-urbancruiser-ebella.pdf", accessories=f"{DOCS}/urbancruiser-ebella-accessory-brochure.pdf", colours=[
        ("Cafe White", f"{S3}/a32/colors/Artic-White-MT-1050x350.webp"),
        ("Bluish Black", f"{S3}/a32/colors/Bluish-Black-MT-1050x350.webp"),
        ("Gaming Grey", f"{S3}/a32/colors/Grandeur-Grey-MT-1050x350.webp"),
        ("Enticing Silver", f"{S3}/a32/colors/Splendid-Silver-MT-1050x350.webp"),
        ("Sportin Red", f"{S3}/a32/colors/Opulent-Red-MT-1050x350.webp"),
        ("Cafe White Dual Tone", f"{S3}/a32/colors/Artic-White%20DT-1050x350.webp"),
        ("Sportin Red Dual Tone", f"{S3}/a32/colors/Opulent-Red-DT-1050x350.webp"),
        ("Land Breeze Green Dual Tone", f"{S3}/a32/colors/Landbreeze-Green-DT-1050x350.webp"),
        ("Enticing Silver Dual Tone", f"{S3}/a32/colors/Splendid-Silver-DT-1050x350.webp"),
    ]),
    "rumion": dict(id=143, brochure=f"{DOCS}/e-brochure-rumion.pdf", accessories=f"{DOCS}/rumion-accessory-brochure.pdf", colours=[
        (n, f"{S3}/rumion/car-color/monotone/{f}.webp") for n, f in [
            ("Spunky Blue", "spunky-blue"), ("Rustic Brown", "rustic-brown"), ("Iconic Grey", "iconic-grey"),
            ("Cafe White", "cafe-white"), ("Enticing Silver", "enticing-silver"), ("Midnight Black", "midnight-black"),
        ]
    ]),
    "innova-crysta": dict(id=117, brochure=f"{DOCS}/innova-mmc/e-brochure-innova-crysta.pdf", accessories=f"{DOCS}/innova-mmc/inc-accessory-brochure.pdf", colours=[
        ("Platinum White Pearl", f"{S3}/innova-mmc/white-pearl-crystal-color-1600x600.webp"),
        ("Super White", f"{S3}/innova-mmc/super-white-color-1600x600.webp"),
        ("Attitude Black Mica", f"{S3}/innova-mmc/attitude-black-color-1600x600.webp"),
    ]),
    "innova-hycross": dict(id=142, brochure=f"{DOCS}/e-brochure-hycross.pdf", accessories=None, colours=[
        ("Blackish Ageha Glass Flake", f"{S3}/innova-hycross-v2/colour-blackish-ageha-1600x910.webp"),
        ("Attitude Black Mica", f"{S3}/innova-hycross-v2/colour-attitude-black-1600x910.webp"),
        ("Silver Metallic", f"{S3}/innova-hycross-v2/colour-silver-metallic-1600x910.webp"),
        ("Platinum White Pearl", f"{S3}/innova-hycross-v2/colour-platinum-white-pearl-1600x910.webp"),
        ("Super White", f"{S3}/innova-hycross-v2/colour-super-white-1600x910.webp"),
    ]),
    "fortuner": dict(id=131, brochure=f"{DOCS}/fortuner-mmc/combined-brochure-mobile.pdf", accessories=f"{DOCS}/fortuner-mmc/fortuner-accessory-brochure.pdf", colours=[
        ("Platinum White Pearl", f"{S3}/fortuner/fortuner-mmc/car-001.webp"),
        ("Sparkling Black Crystal Shine", f"{S3}/fortuner/fortuner-mmc/car-01.webp"),
        ("Super White", f"{S3}/fortuner/fortuner-mmc/car-03.webp"),
        ("Attitude Black", f"{S3}/fortuner/fortuner-mmc/car-04.webp"),
        ("Avant Garde Bronze", f"{S3}/fortuner/fortuner-mmc/car-05.webp"),
    ]),
    "hilux": dict(id=147, brochure=f"{DOCS}/e-brochure-hilux.pdf", accessories=f"{DOCS}/accessories-brochure-hilux.pdf", colours=[
        ("Sulphur Metallic", f"{S3}/hilux-v1/colors/car-sulphur-metallic-1349x759.webp"),
        ("Emotional Red", f"{S3}/hilux-v1/colors/car-emotional-red-1349x759.webp"),
        ("Platinum Pearl White Metallic", f"{S3}/hilux-v1/colors/car-platinum-pearl-white-metallic-1349x759.webp"),
        ("Ash", f"{S3}/hilux-v1/colors/car-ash-1349x759.webp"),
        ("Attitude Black", f"{S3}/hilux-v1/colors/car-attitude-black-1349x759.webp"),
        ("Super White", f"{S3}/hilux-v1/colors/car-super-white-1349x759.webp"),
    ]),
    "camry-hybrid": dict(id=129, brochure=f"{DOCS}/e-brochure-camry-hybrid.pdf", accessories=None, colours=[
        (n, f"{S1}/new-camry/{f}-1920x850.webp") for n, f in [
            ("Platinum White Pearl", "platinum-white"), ("Precious Metal", "precious-metal"), ("Cement Grey", "cement-grey"),
            ("Attitude Black", "attitude-black"), ("Dark Blue", "dark-blue"), ("Emotional Red", "emotional-red"),
        ]
    ]),
    # Toyota's site has no Vellfire brochure; the dealer's copy is hosted with the site.
    "vellfire": dict(id=135, brochure="/brochures/e-brochure-vellfire.pdf", accessories=None, colours=[
        ("Platinum White Pearl", f"{S3}/vellfire/colors/new-vellfire-white.webp"),
        ("Black", f"{S3}/vellfire/colors/new-vellfire-black.webp"),
    ]),
    "land-cruiser-300": dict(id=144, brochure=f"{DOCS}/e-brochure-lc-300.pdf", accessories=None, colours=[
        ("Precious White Pearl", f"{S3}/lc300/lc300-LX-EXT-W-1250x750.webp"),
        ("Attitude Black", f"{S3}/lc300/lc300-LX-EXT-B-1250x750.webp"),
    ]),
}

UA = {"User-Agent": "Mozilla/5.0"}


def fetch(url, tries=6):
    # Toyota's image servers answer 502 now and then: try again with a growing pause.
    for n in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return r.read()
        except Exception:  # noqa: BLE001
            if n == tries - 1:
                raise
            time.sleep(1.5 * (n + 1))


def save_webp(url, path, width):
    """Copy a picture as webp, at most `width` wide. A picture already copied is kept (delete it to refresh)."""
    from PIL import Image  # only needed with --download

    if os.path.exists(path):
        return
    data = fetch(url)

    img = Image.open(io.BytesIO(data))
    img = img.convert("RGBA") if img.mode in ("P", "LA", "RGBA") else img.convert("RGB")
    if img.width > width:
        img = img.resize((width, round(img.height * width / img.width)), Image.LANCZOS)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, "WEBP", quality=80, method=6)


def file_slug(name):
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def main():
    download = "--download" in sys.argv
    media = {}
    failures = []
    for slug, m in MODELS.items():
        car_url = f"{DEALER_IMG}/{m['id']}.jpg"
        entry = {"car": car_url, "brochure": m["brochure"], "accessoriesBrochure": m["accessories"],
                 "colours": [{"name": n, "image": u} for n, u in m["colours"]]}
        if download:
            try:
                save_webp(car_url, os.path.join(PUBLIC, slug, "car.webp"), 1000)
                entry["car"] = f"/cars/{slug}/car.webp"
            except Exception as e:  # noqa: BLE001
                failures.append(f"{slug} car: {e}")
            for c in entry["colours"]:
                try:
                    save_webp(c["image"], os.path.join(PUBLIC, slug, "colours", f"{file_slug(c['name'])}.webp"), 1200)
                    c["image"] = f"/cars/{slug}/colours/{file_slug(c['name'])}.webp"
                except Exception as e:  # noqa: BLE001
                    failures.append(f"{slug} {c['name']}: {e}")
        media[slug] = entry
        print(f"{slug}: {len(entry['colours'])} colours{' (downloaded)' if download else ''}")

    with open(MEDIA_TS, "w") as f:
        f.write("// Generated by scripts/site/fetch_toyota_media.py: model and colour photos and Toyota's brochure links,\n")
        f.write("// from the sources rajeshtoyota.com uses. Do not edit by hand; re-run the script.\n")
        f.write("export type ModelMedia = {\n  car: string | null;\n  brochure: string | null;\n  accessoriesBrochure: string | null;\n")
        f.write("  colours: { name: string; image: string }[];\n};\n\n")
        f.write("export const MEDIA: Record<string, ModelMedia> = ")
        f.write(json.dumps(media, indent=2))
        f.write(";\n")
    if failures:
        print("FAILED:\n  " + "\n  ".join(failures))
        sys.exit(1)


if __name__ == "__main__":
    main()
