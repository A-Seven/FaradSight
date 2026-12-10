
import pdfplumber, json
p = r"D:/Guan/Desktop/versastat-series-brochure_revg.pdf"
out = []
with pdfplumber.open(p) as pdf:
    for i, page in enumerate(pdf.pages):
        out.append({"page": i+1, "text": page.extract_text() or ""})
with open(r"E:/Guan/project/FaradSight/.tmp_pdf.json","w",encoding="utf-8") as f:
    json.dump({"pages": len(out), "data": out}, f, ensure_ascii=False)
