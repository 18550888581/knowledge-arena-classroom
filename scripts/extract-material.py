"""可选的本地取文工具。只读指定的一份无学生信息的教学材料，不生成题目。"""

import argparse
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
WORD = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def word_text(src):
    with ZipFile(src) as doc:
        root = ElementTree.fromstring(doc.read("word/document.xml"))
    lines = []
    for i, p in enumerate(root.iter(WORD + "p"), 1):
        text = "".join(n.text or "" for n in p.iter(WORD + "t")).strip()
        if text:
            lines.append(f"[段落 {i}] {text}")
    if any(n.tag.endswith(("}drawing", "}oMath", "}object", "}tbl")) for n in root.iter()):
        print("含图片、公式、对象或表格，请对照原稿检查顺序、符号和条件。")
    return lines


def pdf_text(src):
    try:
        from pypdf import PdfReader
    except ImportError:
        raise SystemExit("读取 PDF 需要在本地 Python 环境安装 pypdf，也可让 Agent 用已有 PDF 工具。")
    lines = []
    for i, page in enumerate(PdfReader(src).pages, 1):
        text = (page.extract_text() or "").strip()
        if len(text) < 12:
            print(f"第 {i} 页文字很少，请检查是否需要本机 OCR。")
        if text:
            lines.append(f"[第 {i} 页]\n{text}")
    return lines


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path)
    src = parser.parse_args().file
    read = {".docx": word_text, ".pdf": pdf_text}.get(src.suffix.lower())
    if not read:
        raise SystemExit("仅支持 .docx 或 .pdf，旧版 .doc 请先在本机另存为 .docx。")
    chunks = read(src)
    if not chunks:
        raise SystemExit("未读到正文。请对照原文件或先使用本机 OCR，不要据此制题。")
    folder = ROOT / "local" / "extracted"
    folder.mkdir(parents=True, exist_ok=True)
    out = folder / (src.name + ".txt")
    if out.exists():
        raise SystemExit("同名提取结果已存在。请核对版本，给新材料另取文件名。")
    with out.open("x", encoding="utf-8") as dest:
        dest.write("\n\n".join(chunks) + "\n")
    print(f"已提取 {len(chunks)} 个段落或页面，见 local/extracted/{out.name}。请复核后再生成题目。")


if __name__ == "__main__":
    main()
