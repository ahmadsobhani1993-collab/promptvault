import sys
from pathlib import Path
from pypdf import PdfReader, PdfWriter
from ketab_ocr.book import convert

src, out = sys.argv[1], Path(sys.argv[2])
first, last, max_pages = int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5])
out.mkdir(parents=True, exist_ok=True)

reader = PdfReader(src)
n = len(reader.pages)
a, b = max(1, first or 1), min(n, last or n)
if a > b:
    sys.exit("بازهٔ صفحه نامعتبر است.")
if b - a + 1 > max_pages:
    sys.exit(f"حداکثر {max_pages} صفحه در هر درخواست مجاز است.")

if (a, b) != (1, n):
    w = PdfWriter()
    for i in range(a - 1, b):
        w.add_page(reader.pages[i])
    sliced = out / "slice.pdf"
    w.write(str(sliced))
    src = str(sliced)

result = convert(src, str(out), title="book")
if result.markdown is None:
    sys.exit("خروجی Markdown پیدا نشد.")
if result.docx is None or not result.docx.is_file():
    sys.exit("خروجی Word پیدا نشد.")

(out / "result.md").write_text(result.markdown.read_text("utf-8"), "utf-8")
