"""데이터 클린저 - 드래그 앤 드롭 GUI (PySide6)."""

from __future__ import annotations

import os
import subprocess
import sys
import traceback

from PySide6.QtCore import QEvent, Qt, QThread, Signal
from PySide6.QtGui import QFont
from PySide6.QtWidgets import (
    QApplication, QCheckBox, QFileDialog, QFrame, QHBoxLayout, QLabel, QMainWindow,
    QPlainTextEdit, QPushButton, QVBoxLayout, QWidget,
)

from cleanser import __version__
from cleanser.engine import Options, cleanse_file
from cleanser.fileio import SUPPORTED_EXT

APP_NAME = "데이터 클린저"
FILE_FILTER = "데이터 파일 (*.csv *.tsv *.txt *.xlsx *.xlsm *.xls)"


class Worker(QThread):
    log = Signal(str)
    one_done = Signal(str, list)
    one_failed = Signal(str, str)
    all_done = Signal()

    def __init__(self, files, opts):
        super().__init__()
        self.files = files
        self.opts = opts

    def run(self):
        for f in self.files:
            name = os.path.basename(f)
            try:
                res = cleanse_file(f, self.opts, progress=lambda m, n=name: self.log.emit(f"  {n}: {m}"))
                self.log.emit(res.summary)
                self.one_done.emit(f, res.outputs)
            except Exception as e:  # noqa: BLE001
                self.log.emit(traceback.format_exc())
                self.one_failed.emit(f, str(e))
        self.all_done.emit()


class DropZone(QFrame):
    files_dropped = Signal(list)

    IDLE = ("QFrame { border: 2px dashed palette(mid); border-radius: 14px; }"
            "QLabel { border: none; }")
    HOVER = ("QFrame { border: 2px dashed #4472C4; border-radius: 14px; background: rgba(68,114,196,0.08); }"
             "QLabel { border: none; background: transparent; }")

    def __init__(self):
        super().__init__()
        self.setAcceptDrops(True)
        self.setMinimumHeight(170)
        self.setStyleSheet(self.IDLE)
        lay = QVBoxLayout(self)
        title = QLabel("여기에 CSV 또는 엑셀 파일을 끌어다 놓으세요")
        f = QFont()
        f.setPointSize(16)
        f.setBold(True)
        title.setFont(f)
        title.setAlignment(Qt.AlignCenter)
        sub = QLabel("결과는 같은 폴더에 ‘원본파일명_cleansed’로 저장됩니다\n(CSV, TSV, XLSX, XLSM, XLS · 여러 개 가능)")
        sub.setAlignment(Qt.AlignCenter)
        sub.setStyleSheet("color: palette(mid);")
        lay.addStretch()
        lay.addWidget(title)
        lay.addWidget(sub)
        lay.addStretch()

    @staticmethod
    def _paths(event):
        out = []
        for u in event.mimeData().urls():
            p = u.toLocalFile()
            if p and os.path.splitext(p)[1].lower() in SUPPORTED_EXT:
                out.append(p)
        return out

    def dragEnterEvent(self, e):
        if self._paths(e):
            self.setStyleSheet(self.HOVER)
            e.acceptProposedAction()
        else:
            e.ignore()

    def dragLeaveEvent(self, e):
        self.setStyleSheet(self.IDLE)

    def dropEvent(self, e):
        self.setStyleSheet(self.IDLE)
        paths = self._paths(e)
        if paths:
            e.acceptProposedAction()
            self.files_dropped.emit(paths)


class MainWindow(QMainWindow):
    def __init__(self):
        super().__init__()
        self.setWindowTitle(f"{APP_NAME} {__version__}")
        self.resize(720, 620)
        self.worker = None
        self.queue = []
        self.last_output = None

        root = QWidget()
        lay = QVBoxLayout(root)
        lay.setContentsMargins(20, 20, 20, 20)
        lay.setSpacing(12)

        self.drop = DropZone()
        self.drop.files_dropped.connect(self.start)
        lay.addWidget(self.drop)

        row = QHBoxLayout()
        self.pick_btn = QPushButton("파일 선택…")
        self.pick_btn.setMinimumHeight(34)
        self.pick_btn.clicked.connect(self.pick)
        row.addWidget(self.pick_btn)
        self.reveal_btn = QPushButton("결과 파일 위치 열기")
        self.reveal_btn.setMinimumHeight(34)
        self.reveal_btn.setEnabled(False)
        self.reveal_btn.clicked.connect(self.reveal)
        row.addWidget(self.reveal_btn)
        row.addStretch()
        lay.addLayout(row)

        opt = QHBoxLayout()
        self.cb_dedupe = QCheckBox("같은 ID 중복 행 정리")
        self.cb_dedupe.setChecked(True)
        self.cb_dedupe.setToolTip("ID가 같은 행 중 정보가 더 많거나 최신인 행만 남깁니다.\n"
                                  "끄면 검토필요 시트에만 표시합니다.")
        self.cb_kst = QCheckBox("시간대 → KST 변환")
        self.cb_kst.setChecked(True)
        self.cb_kst.setToolTip("Z, +00:00 같은 시간대가 붙은 날짜를 한국 시간으로 바꿉니다.")
        self.cb_mask = QCheckBox("개인정보 마스킹")
        self.cb_mask.setToolTip("휴대폰번호·주민등록번호·이메일을 가립니다.\n끄면 검토필요 시트에만 표시합니다.")
        for cb in (self.cb_dedupe, self.cb_kst, self.cb_mask):
            opt.addWidget(cb)
        opt.addStretch()
        lay.addLayout(opt)

        self.status = QLabel("파일을 기다리는 중")
        lay.addWidget(self.status)

        self.logbox = QPlainTextEdit()
        self.logbox.setReadOnly(True)
        mono = QFont("Menlo")
        mono.setStyleHint(QFont.Monospace)
        mono.setPointSize(11)
        self.logbox.setFont(mono)
        lay.addWidget(self.logbox, 1)

        self.setCentralWidget(root)

    # ----------------------------------------------------------------
    def pick(self):
        files, _ = QFileDialog.getOpenFileNames(self, "정제할 파일 선택", os.path.expanduser("~"), FILE_FILTER)
        if files:
            self.start(files)

    def options(self):
        return Options(mask_pii=self.cb_mask.isChecked(),
                       dedupe_keys=self.cb_dedupe.isChecked(),
                       to_kst=self.cb_kst.isChecked())

    def start(self, files):
        files = [f for f in files if "_cleansed" not in os.path.splitext(os.path.basename(f))[0]] or files
        if self.worker and self.worker.isRunning():
            self.queue.extend(files)
            self.logbox.appendPlainText(f"대기열에 {len(files)}개 추가")
            return
        self.set_busy(True)
        self.status.setText(f"{len(files)}개 파일 처리 중…")
        self.worker = Worker(files, self.options())
        self.worker.log.connect(self.logbox.appendPlainText)
        self.worker.one_done.connect(self.on_done)
        self.worker.one_failed.connect(self.on_failed)
        self.worker.all_done.connect(self.on_all_done)
        self.worker.start()

    def set_busy(self, busy):
        self.pick_btn.setEnabled(not busy)
        self.drop.setEnabled(not busy)
        for cb in (self.cb_dedupe, self.cb_kst, self.cb_mask):
            cb.setEnabled(not busy)

    def on_done(self, src, outputs):
        self.last_output = outputs[0]
        self.reveal_btn.setEnabled(True)
        lines = "\n".join(f"  → {o}" for o in outputs)
        self.logbox.appendPlainText(f"\n✅ 저장 완료: {os.path.basename(src)}\n{lines}\n" + "-" * 60)

    def on_failed(self, src, msg):
        self.logbox.appendPlainText(f"\n❌ 실패: {os.path.basename(src)}\n  {msg}\n" + "-" * 60)

    def on_all_done(self):
        self.set_busy(False)
        if self.queue:
            nxt, self.queue = self.queue, []
            self.start(nxt)
        else:
            self.status.setText("완료 - 다른 파일을 넣을 수 있습니다")

    def reveal(self):
        if not self.last_output:
            return
        if sys.platform == "darwin":
            subprocess.run(["open", "-R", self.last_output], check=False)
        elif sys.platform.startswith("win"):
            subprocess.run(["explorer", "/select,", os.path.normpath(self.last_output)], check=False)
        else:
            subprocess.run(["xdg-open", os.path.dirname(self.last_output)], check=False)


class App(QApplication):
    """Dock 아이콘에 파일을 끌어다 놓는 경우(macOS FileOpen 이벤트)도 처리."""

    def __init__(self, argv):
        super().__init__(argv)
        self.window = None
        self.pending = []

    def event(self, e):
        if e.type() == QEvent.FileOpen:
            path = e.file()
            if path and os.path.splitext(path)[1].lower() in SUPPORTED_EXT:
                if self.window:
                    self.window.start([path])
                else:
                    self.pending.append(path)
            return True
        return super().event(e)


def main():
    app = App(sys.argv)
    app.setApplicationName(APP_NAME)
    w = MainWindow()
    app.window = w
    w.show()
    args = [a for a in sys.argv[1:] if os.path.isfile(a)]
    if app.pending or args:
        w.start(app.pending + args)
    sys.exit(app.exec())


if __name__ == "__main__":
    main()
