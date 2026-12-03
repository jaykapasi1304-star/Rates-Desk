"""Assemble RatesDesk.zip: dashboard (offline copy), Python kit, digests."""
import shutil, zipfile, json
from pathlib import Path
W = Path(__file__).resolve().parent
D = W / "dist" / "RatesDesk"
if D.exists():
    shutil.rmtree(D)
(D / "python" / "samples").mkdir(parents=True); (D / "python" / "output").mkdir(); (D / "digests").mkdir()
shutil.copy(W / "pkg_README.md", D / "README.md")
shutil.copy(W / "index.html", D / "Rates Desk (offline copy).html")
for f in ("README.md", "requirements.txt", "validate.py", "fetch_market.py", "fetch_history.py", "models_check.py", "var_check.py", "cms_check.py"):
    shutil.copy(W / "pykit" / f, D / "python" / f)
for f in ("sample_export.json", "conventions_export.json", "models_export.json", "cms_smile.json"):
    shutil.copy(W / "pykit" / "samples" / f, D / "python" / "samples" / f)
dg = json.loads((W / "digest" / "latest.json").read_text(encoding="utf-8"))
shutil.copy(W / "digest" / "latest.json", D / "digests" / f"digest_{dg['asOf']}.json")
z = W / "dist" / "RatesDesk.zip"
z.unlink(missing_ok=True)
with zipfile.ZipFile(z, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    for p in sorted(D.rglob("*")):
        arc = p.relative_to(D.parent).as_posix() + ("/" if p.is_dir() else "")
        if p.is_dir():
            if not any(p.iterdir()):
                zf.writestr(arc, "")
        else:
            zf.write(p, arc)
print(z, f"{z.stat().st_size/1024:.0f} KB")
for i in zipfile.ZipFile(z).infolist():
    print(f"  {i.file_size/1024:8.1f} KB  {i.filename}")
