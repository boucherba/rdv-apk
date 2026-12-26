"""Verify the ZIP/APK contains exactly the same bytes as the GitHub Pages source."""
from pathlib import Path
import sys
import zipfile

root = Path(__file__).resolve().parents[1]
apk = Path(sys.argv[1])
files = [root / n for n in ("index.html", "style.css", "app.js", "rdv-data.js")]
files += [p for p in (root / "assets").rglob("*") if p.is_file()]
with zipfile.ZipFile(apk) as archive:
    assert archive.testzip() is None, "APK ZIP structure is invalid"
    assert "AndroidManifest.xml" in archive.namelist()
    assert "classes.dex" in archive.namelist()
    for f in files:
        archived = "assets/" + f.relative_to(root).as_posix()
        assert archive.read(archived) == f.read_bytes(), f"Different asset: {archived}"
print(f"OK — {apk.name}: {len(files)} shared web files match exactly.")
