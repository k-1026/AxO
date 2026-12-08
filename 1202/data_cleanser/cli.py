"""명령줄 실행: python cli.py 파일1 [파일2 ...] [--mask-pii] [--keep-dup-ids] [--no-kst]"""

import argparse
import sys

from cleanser.engine import Options, cleanse_file


def main():
    p = argparse.ArgumentParser(description="CSV/Excel 데이터 클린징")
    p.add_argument("files", nargs="+")
    p.add_argument("--mask-pii", action="store_true", help="개인정보 마스킹")
    p.add_argument("--keep-dup-ids", action="store_true", help="ID 중복 행을 지우지 않고 표시만")
    p.add_argument("--no-kst", action="store_true", help="시간대 변환 끄기")
    a = p.parse_args()
    opts = Options(mask_pii=a.mask_pii, dedupe_keys=not a.keep_dup_ids, to_kst=not a.no_kst)
    code = 0
    for f in a.files:
        try:
            res = cleanse_file(f, opts, progress=lambda m: print(f"  {m}"))
            print(res.summary)
            for o in res.outputs:
                print(f"→ {o}")
        except Exception as e:  # noqa: BLE001
            print(f"실패: {f}: {e}", file=sys.stderr)
            code = 1
    sys.exit(code)


if __name__ == "__main__":
    main()
