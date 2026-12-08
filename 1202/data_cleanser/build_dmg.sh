#!/bin/bash
# 맥북 터미널에서 실행:  bash build_dmg.sh
# 결과: dist/DataCleanser-<버전>.dmg
set -euo pipefail
cd "$(dirname "$0")"

APP="DataCleanser"
VOLNAME="데이터 클린저"
PY="${PYTHON:-python3}"

if ! command -v "$PY" >/dev/null 2>&1; then
  echo "❌ python3 가 없습니다. https://www.python.org/downloads/macos/ 에서 설치한 뒤 다시 실행하세요."
  exit 1
fi
if ! "$PY" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)'; then
  echo "❌ Python 3.9 이상이 필요합니다. 현재: $("$PY" --version)"
  exit 1
fi
VERSION="$("$PY" -c 'import cleanser; print(cleanser.__version__)')"

echo "▶ 1/5 빌드용 가상환경 준비"
rm -rf .venv-build build dist
"$PY" -m venv .venv-build
# shellcheck disable=SC1091
source .venv-build/bin/activate
python -m pip install --upgrade pip >/dev/null
python -m pip install -r requirements.txt pyinstaller

echo "▶ 2/5 클린징 엔진 테스트"
python tests/run_tests.py

echo "▶ 3/5 앱 번들 만들기 (PyInstaller)"
pyinstaller --noconfirm --clean DataCleanser.spec

echo "▶ 4/5 로컬 서명(ad-hoc)"
codesign --force --deep --sign - "dist/$APP.app"

echo "▶ 5/5 DMG 만들기"
STAGE="dist/dmg"
mkdir -p "$STAGE"
cp -R "dist/$APP.app" "$STAGE/"
ln -s /Applications "$STAGE/Applications"
hdiutil create -volname "$VOLNAME" -srcfolder "$STAGE" -ov -format UDZO "dist/$APP-$VERSION.dmg"
rm -rf "$STAGE"

deactivate
echo ""
echo "✅ 완료: $(pwd)/dist/$APP-$VERSION.dmg"
echo "   DMG를 열고 DataCleanser 아이콘을 Applications 폴더로 끌어다 놓으면 설치됩니다."
