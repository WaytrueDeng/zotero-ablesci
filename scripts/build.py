"""Build a Zotero XPI and its JSON update manifest for a GitHub repository."""
import argparse
import hashlib
import json
import os
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parent.parent
REPO_RE = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")
BRANCH_RE = re.compile(r"^[A-Za-z0-9._/-]+$")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--github-repo",
        default=os.environ.get("GITHUB_REPOSITORY"),
        help="GitHub OWNER/REPOSITORY (defaults to GITHUB_REPOSITORY)",
    )
    parser.add_argument("--default-branch", default="main", help="GitHub default branch for updates.json")
    args = parser.parse_args()
    if not args.github_repo or not REPO_RE.fullmatch(args.github_repo):
        parser.error("provide a valid --github-repo OWNER/REPOSITORY")
    if not BRANCH_RE.fullmatch(args.default_branch) or ".." in args.default_branch:
        parser.error("provide a valid --default-branch")

    manifest = json.loads((ROOT / "addon" / "manifest.json").read_text(encoding="utf-8"))
    version = manifest["version"]
    addon = manifest["applications"]["zotero"]
    addon_id = addon["id"]
    update_url = addon["update_url"].replace("__GITHUB_REPOSITORY__", args.github_repo)
    update_url = update_url.replace("__GITHUB_DEFAULT_BRANCH__", args.default_branch)
    if "__GITHUB_" in update_url:
        raise SystemExit("Unresolved manifest placeholder in update_url")
    manifest["applications"]["zotero"]["update_url"] = update_url

    output_dir = ROOT / "dist"
    output_dir.mkdir(exist_ok=True)
    xpi = output_dir / f"zotero-ablesci-{version}.xpi"
    for old in output_dir.glob("zotero-ablesci-*.xpi"):
        old.unlink()
    with ZipFile(xpi, "w", ZIP_DEFLATED) as archive:
        for path in sorted((ROOT / "addon").rglob("*")):
            if not path.is_file():
                continue
            relative = path.relative_to(ROOT / "addon")
            if relative.as_posix() == "manifest.json":
                data = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode()
                archive.writestr(relative.as_posix(), data)
            else:
                archive.write(path, relative)

    digest = hashlib.sha256(xpi.read_bytes()).hexdigest()
    release_url = f"https://github.com/{args.github_repo}/releases/download/v{version}/{xpi.name}"
    updates = {
        "addons": {
            addon_id: {
                "updates": [
                    {
                        "version": version,
                        "update_link": release_url,
                        "update_hash": f"sha256:{digest}",
                        "applications": {
                            "zotero": {
                                "strict_min_version": addon["strict_min_version"],
                                "strict_max_version": addon["strict_max_version"],
                            }
                        },
                    }
                ]
            }
        }
    }
    update_manifest = output_dir / "updates.json"
    update_manifest.write_text(json.dumps(updates, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(xpi)
    print(update_manifest)


if __name__ == "__main__":
    main()
