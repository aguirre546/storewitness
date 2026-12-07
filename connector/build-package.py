"""Build a Windows x64 release ZIP from this connector's explicit public files only.

Run with .venv/Scripts/python.exe build-package.py --output <artifact directory>.
Requires requirements.txt and build-requirements.txt in the build environment.
"""
import argparse
import hashlib
import importlib.metadata as metadata
import json
from pathlib import Path
import shutil
import subprocess
import sys
import zipfile

ROOT = Path(__file__).resolve().parent
VERSION = '2026.12.07'


def digest(path):
    return hashlib.file_digest(path.open('rb'), 'sha256').hexdigest()


def build(output, reuse_runtime=False):
    if sys.platform != 'win32' or sys.maxsize <= 2**32:
        raise SystemExit('Build this release with Windows x64 Python.')
    output = output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    stage = output / 'StoreWitness-CCTV-Windows'
    if stage.exists():
        raise SystemExit('Package staging already exists. Choose an empty output folder; existing artifacts are preserved.')
    command = [sys.executable, '-m', 'PyInstaller', '--noconfirm', '--clean', '--onedir', '--console',
               '--name', 'StoreWitness-Connector', '--distpath', str(output / 'runtime'),
               '--workpath', str(output / 'build'), '--specpath', str(output / 'build'),
               '--collect-submodules', 'rapidocr', '--collect-binaries', 'onnxruntime', '--collect-all', 'pyclipper',
               '--collect-all', 'shapely', '--collect-all', 'omegaconf',
               '--copy-metadata', 'rapidocr', '--copy-metadata', 'opencv-python', '--copy-metadata', 'onnxruntime',
               '--exclude-module', 'onnxruntime.transformers', '--exclude-module', 'onnxruntime.tools',
               '--exclude-module', 'rapidocr.inference_engine.pytorch', '--exclude-module', 'rapidocr.inference_engine.tensorrt']
    import rapidocr
    rapid_root = Path(rapidocr.__file__).parent
    for name in ('config.yaml', 'default_models.yaml', 'models'):
        command.extend(['--add-data', str(rapid_root / name) + ':rapidocr' + ('/models' if name == 'models' else '')])
    for name in ('setup.html', 'setup.css', 'setup.js'):
        command.extend(['--add-data', str(ROOT / name) + ':.'])
    command.append(str(ROOT / 'launcher.py'))
    if not reuse_runtime:
        subprocess.run(command, cwd=ROOT, check=True)
    elif not (output / 'runtime' / 'StoreWitness-Connector' / 'StoreWitness-Connector.exe').is_file():
        raise SystemExit('No existing frozen runtime to package.')
    stage.mkdir()
    shutil.copytree(output / 'runtime' / 'StoreWitness-Connector', stage / 'payload')
    mapping = {'Install-Connector.ps1': 'Install-Connector.ps1', 'Connector.Common.ps1': 'Connector.Common.ps1',
               'Start-InstalledConnector.ps1': 'Start-Connector.ps1', 'Stop-Connector.ps1': 'Stop-Connector.ps1',
               'Uninstall-Connector.ps1': 'Uninstall-Connector.ps1', 'WINDOWS_QUICK_START.txt': 'QUICK_START.txt'}
    for source, target in mapping.items():
        shutil.copyfile(ROOT / source, stage / target)
    (stage / 'Install.cmd').write_text('@echo off\r\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install-Connector.ps1"\r\npause\r\n', encoding='ascii')
    licenses = stage / 'LICENSES'
    licenses.mkdir()
    components = []
    for distribution in sorted(metadata.distributions(), key=lambda item: item.metadata.get('Name', '').lower()):
        name = distribution.metadata.get('Name', 'unknown')
        license_name = distribution.metadata.get('License-Expression') or distribution.metadata.get('License') or 'See included license files and project source.'
        components.append(dict(name=name, version=distribution.version, license=license_name,
                               homepage=distribution.metadata.get('Home-page') or distribution.metadata.get('Project-URL')))
        for file in distribution.files or ():
            # Include complete installed license/notice texts, never arbitrary config/runtime files.
            license_file = file.name.lower().startswith(('license', 'copying', 'notice', 'copyright'))
            metadata_license = any(part.endswith('.dist-info') for part in file.parts) and 'licenses' in file.parts
            if (license_file or metadata_license) and file.suffix.lower() not in ('.py', '.pyc', '.pyd', '.dll'):
                source = distribution.locate_file(file)
                if source.is_file():
                    # Short, collision-free paths also extract under ordinary Windows path limits.
                    target = licenses / name / (hashlib.sha256(str(file).encode()).hexdigest()[:8] + '-' + source.name[:80])
                    target.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(source, target)
    for candidate in (Path(sys.base_prefix) / 'LICENSE.txt', Path(sys.base_prefix) / 'LICENSE'):
        if candidate.exists():
            shutil.copyfile(candidate, licenses / 'Python-LICENSE.txt')
    components.append(dict(name='Python', version=sys.version.split()[0], license='Python Software Foundation License', homepage='https://www.python.org/'))
    (stage / 'COMPONENTS.json').write_text(json.dumps(components, indent=2), encoding='utf-8')
    (stage / 'THIRD_PARTY_NOTICES.txt').write_text(
        'StoreWitness CCTV Connector '+VERSION+'\nWindows x64 prototype by Victor Aguirre.\n\n'
        'Bundled runtime: Python, OpenCV, RapidOCR, ONNX Runtime and their dependencies.\n'
        'See COMPONENTS.json and LICENSES for versions and full license texts.\n'
        'Models are the three RapidAI/RapidOCR 3.9.2 default ONNX OCR models, distributed with RapidOCR under Apache-2.0.\n'
        'Model source: https://github.com/RapidAI/RapidOCR and its default_models.yaml registry.\n'
        'PaddleOCR upstream: https://github.com/PaddlePaddle/PaddleOCR (Apache-2.0).\n'
        'OpenCV includes third-party FFmpeg components; their notices are included in LICENSES.\n'
        'The package is unsigned. No affiliation with camera vendors or Google is implied.\n'
        'Build tools may appear in COMPONENTS.json even though they do not run during camera monitoring.\n', encoding='utf-8')
    manifest = []
    for file in sorted(stage.rglob('*')):
        if file.is_file():
            if any(part.lower() in ('private', '.venv', '__pycache__') for part in file.relative_to(stage).parts):
                raise RuntimeError('Private/build directory entered package.')
            manifest.append(dict(path=file.relative_to(stage).as_posix(), bytes=file.stat().st_size, sha256=digest(file)))
    (stage / 'SHA256SUMS.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    archive = output / 'StoreWitness-CCTV-Windows.zip'
    with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as bundle:
        for file in sorted(stage.rglob('*')):
            if file.is_file():
                bundle.write(file, str(file.relative_to(output)))
    report = dict(version=VERSION, path=str(archive), bytes=archive.stat().st_size,
                  sha256=digest(archive), files=len(manifest)+1, models=[item for item in manifest if item['path'].endswith('.onnx')])
    (output / 'package-report.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--reuse-runtime', action='store_true', help='Repackage an already tested runtime after changing installer text/scripts only.')
    args = parser.parse_args()
    build(args.output, args.reuse_runtime)
