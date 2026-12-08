# -*- mode: python ; coding: utf-8 -*-
# PyInstaller 설정: macOS 앱 번들(DataCleanser.app) 생성

from cleanser import __version__

a = Analysis(
    ["app.py"],
    pathex=["."],
    binaries=[],
    datas=[],
    hiddenimports=[],
    excludes=["tkinter", "numpy", "pandas", "matplotlib", "PIL", "IPython"],
    noarchive=False,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="DataCleanser",
    debug=False,
    strip=False,
    upx=False,
    console=False,
    argv_emulation=False,
)

coll = COLLECT(exe, a.binaries, a.datas, strip=False, upx=False, name="DataCleanser")

app = BUNDLE(
    coll,
    name="DataCleanser.app",
    icon=None,
    bundle_identifier="com.local.datacleanser",
    info_plist={
        "CFBundleName": "DataCleanser",
        "CFBundleDisplayName": "데이터 클린저",
        "CFBundleShortVersionString": __version__,
        "CFBundleVersion": __version__,
        "NSHighResolutionCapable": True,
        "LSMinimumSystemVersion": "11.0",
        "CFBundleDocumentTypes": [
            {
                "CFBundleTypeName": "Spreadsheet or CSV",
                "CFBundleTypeRole": "Viewer",
                "LSHandlerRank": "Alternate",
                "LSItemContentTypes": [
                    "public.comma-separated-values-text",
                    "public.tab-separated-values-text",
                    "public.plain-text",
                    "org.openxmlformats.spreadsheetml.sheet",
                    "org.openxmlformats.spreadsheetml.sheet.macroenabled",
                    "com.microsoft.excel.xls",
                ],
            }
        ],
    },
)
