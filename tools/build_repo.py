#!/usr/bin/env python3
"""
Build the PixInsight update repository served from docs/ (GitHub Pages).

  python3 tools/build_repo.py --user <github_user>

Creates, for the current script version:
  docs/BroadbandStarless-<version>-PI196.zip   V8 script, PixInsight 1.9.6 and later
  docs/updates.xri                              repository index

The archive follows the layout required by PixInsight:
  src/scripts/BroadbandStarless/BroadbandStarless.js  (+ .xsgn if present next to the .js)
  src/scripts/BroadbandStarless/LICENSE

Order for a signed release: sign the script with CodeSign, run this tool, sign
docs/updates.xri with CodeSign as the very last step, then commit.
"""
import argparse, datetime, hashlib, os, re, sys, zipfile
from xml.sax.saxutils import escape

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NAME = "BroadbandStarless"

PACKAGES = [
    {
        "script": "scripts/BroadbandStarless.js",
        "suffix": "PI196",
        "version": "1.9.6:1.9.99",
        "title": "BroadbandStarless {v} (PixInsight 1.9.6 and later)",
        "desc": "Builds a linear starless RGB image and a linear star image from three R, G and B masters: "
                "ChannelCombination, ImageSolver, SpectrophotometricFluxCalibration, MultiscaleGradientCorrection "
                "(MARS database), automatic sky background preview, "
                "BackgroundNeutralization, BlurXTerminator (correct only), "
                "SpectrophotometricColorCalibration, BlurXTerminator, StarXTerminator and optional "
                "NoiseXTerminator, then an optional auto STF. An optional L master gets its own linear line "
                "(gradient correction, BlurXTerminator, StarXTerminator, NoiseXTerminator) and a separate starless L image. "
                "Main settings of each tool in advanced mode, "
                "source images left untouched. English or French interface. Requires a MARS database "
                "and the RC Astro tools. Installs under Script > JPS > BroadbandStarless."
                " Masters already drizzle 2x are recognized: stars removed at 2x, results at 1x. "
                "Optional second gradient pass.",
    },
]
NOTICE = "Copyright (c) 2026 Jacques Pouyaud. GNU GPL v3 or later. Source: https://github.com/{user}/" + NAME


def script_version(path):
    m = re.search(r'var SCRIPT_VERSION\s*=\s*"([^"]+)"', open(path, encoding="utf-8").read())
    if not m:
        sys.exit("SCRIPT_VERSION not found in " + path)
    return m.group(1)


def build_zip(pkg, version, outdir):
    src = os.path.join(ROOT, pkg["script"])
    base = os.path.splitext(os.path.basename(src))[0]
    zname = "%s-%s-%s.zip" % (NAME, version, pkg["suffix"])
    zpath = os.path.join(outdir, zname)
    entries = [(src, "src/scripts/%s/%s.js" % (NAME, base)),
               (os.path.join(ROOT, "LICENSE"), "src/scripts/%s/LICENSE" % NAME)]
    sig = os.path.splitext(src)[0] + ".xsgn"
    if os.path.exists(sig):
        entries.append((sig, "src/scripts/%s/%s.xsgn" % (NAME, base)))
    # fixed timestamps: the same sources always give the same archive (and SHA-1)
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
        for f, arc in entries:
            info = zipfile.ZipInfo(arc, date_time=(2026, 1, 1, 0, 0, 0))
            info.external_attr = 0o644 << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(info, open(f, "rb").read())
    sha1 = hashlib.sha1(open(zpath, "rb").read()).hexdigest()
    return zname, sha1, os.path.exists(sig)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--user", required=True, help="GitHub user name (GitHub Pages host)")
    ap.add_argument("--date", default=datetime.date.today().strftime("%Y%m%d"), help="release date YYYYMMDD")
    a = ap.parse_args()
    server = "https://%s.github.io/%s/" % (a.user, NAME)
    # archives are served by jsDelivr from the release tag, which must exist on GitHub
    archives = "https://cdn.jsdelivr.net/gh/%s/%s@v%s/docs/"
    outdir = os.path.join(ROOT, "docs")
    os.makedirs(outdir, exist_ok=True)
    for f in os.listdir(outdir):                      # drop archives from older releases
        if f.startswith(NAME + "-") and f.endswith(".zip"):
            os.remove(os.path.join(outdir, f))
    lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<xri version="1.0">', '   <description>',
             '      <p>BroadbandStarless: linear RGB pipeline (ChannelCombination, ImageSolver, SPFC, MGC, background preview, '
             'BackgroundNeutralization, BlurXTerminator, SPCC, StarXTerminator) from R, G and B masters.</p>',
             '      <p>Add %s under Resources &gt; Updates &gt; Manage Repositories.</p>' % escape(server),
             '   </description>']
    for pkg in PACKAGES:
        v = script_version(os.path.join(ROOT, pkg["script"]))
        zname, sha1, signed = build_zip(pkg, v, outdir)
        print("%-40s sha1 %s  %s" % (zname, sha1, "signed" if signed else "UNSIGNED"))
        lines += ['   <platform os="all" arch="noarch" version="%s">' % pkg["version"],
                  '      <package fileName="%s" sha1="%s" type="script" releaseDate="%s" serverURL="%s">'
                  % (zname, sha1, a.date, escape(archives % (a.user, NAME, v))),
                  '         <title>%s</title>' % escape(pkg["title"].format(v=v)),
                  '         <description>',
                  '            <p>%s</p>' % escape(pkg["desc"]),
                  '            <p>%s</p>' % escape(NOTICE.format(user=a.user)),
                  '         </description>',
                  '      </package>',
                  '   </platform>']
    lines.append('</xri>')
    open(os.path.join(outdir, "updates.xri"), "w", encoding="utf-8").write("\n".join(lines) + "\n")
    print("docs/updates.xri written.")


if __name__ == "__main__":
    main()
