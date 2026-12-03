"""Build the installer from an Electron win-unpacked directory."""

import os
from pathlib import Path
import subprocess
import sys
import tempfile


def main():
    if len(sys.argv) != 4:
        raise SystemExit("Usage: build-nsis.py /path/to/makensis win-unpacked output.exe")
    compiler, unpacked, output = (Path(arg).resolve() for arg in sys.argv[1:])
    if not (unpacked / "Storage Guardian.exe").is_file():
        raise SystemExit("The input must be a packaged Windows build of Storage Guardian.")
    script = Path(__file__).with_name("storage-guardian.nsi")
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as staging:
        manifest = Path(staging) / "uninstall-files.nsh"
        files = []
        directories = []
        for entry in sorted(unpacked.rglob("*")):
            relative = str(entry.relative_to(unpacked)).replace("/", "\\")
            if entry.is_symlink() or any(char in relative for char in '$"\r\n'):
                raise SystemExit(f"Unsupported installer path: {relative}")
            if entry.is_dir():
                directories.append(relative)
            else:
                files.append(relative)
        lines = [f'Delete "$INSTDIR\\{name}"' for name in files]
        lines.extend(f'RMDir "$INSTDIR\\{name}"' for name in reversed(directories))
        manifest.write_text("\n".join(lines) + "\n", encoding="utf-8")
        subprocess.run([
            str(compiler), "-V2", f"-DPAYLOAD={unpacked}",
            f"-DOUTPUT={output}", f"-DUNINSTALL_FILES={manifest}", str(script.resolve())
        ], check=True, env=os.environ.copy())


if __name__ == "__main__":
    main()
