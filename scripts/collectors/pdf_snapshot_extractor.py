#!/usr/bin/env python3
"""
HaruElec v4.0 - Domestic CBT PDF Snapshot Extractor
Extracts 전기기사 questions, options, answers, and cropped circuit/diagram WebP snapshots
from local PDF archives (e.g., /Users/kotinet/Documents/comcbt_kt_files).
"""

import argparse
import hashlib
import io
import json
import os
import re
from pathlib import Path

try:
    import fitz  # PyMuPDF
    from PIL import Image
except ImportError as exc:
    raise SystemExit(
        "PyMuPDF (fitz) and Pillow (PIL) are required. Run with /Users/kotinet/Documents/시험지/.venv/bin/python3"
    ) from exc


SUBJECT_BY_RANGE = [
    (1, 20, 1, "전기자기학", "전기자기학"),
    (21, 40, 2, "전력공학", "전력공학"),
    (41, 60, 3, "전기기기", "전기기기"),
    (61, 80, 4, "회로이론 및 제어공학", "회로이론"),
    (81, 100, 5, "전기설비기술기준", "전기설비기술기준"),
]


def subject_info_for_qnum(qnum: int):
    for start, end, sid, sname, sub in SUBJECT_BY_RANGE:
        if start <= qnum <= end:
            if qnum >= 71 and sid == 4:
                return sid, sname, "제어공학"
            return sid, sname, sub
    return 1, "전기자기학", "전기자기학"


def parse_year_label(filename: str) -> str:
    m = re.search(r"(20\d{2})(\d{2})(\d{2})", filename)
    if m:
        y, mo, _ = m.groups()
        round_num = "1" if int(mo) <= 4 else ("2" if int(mo) <= 7 else "3")
        return f"{y}년 {round_num}회 기출"
    return "국내 CBT 기출"


def extract_exam_pdf(pdf_path: Path, snap_dir: Path, max_items: int = 20):
    doc = fitz.open(str(pdf_path))
    year_label = parse_year_label(pdf_path.name)
    batch_slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", pdf_path.stem)[:40]
    out_snap_dir = snap_dir / batch_slug
    out_snap_dir.mkdir(parents=True, exist_ok=True)

    candidates = []
    q_header_re = re.compile(r"^(\d{1,3})\.\s+(.+)")
    choice_re = re.compile(r"[①②③④]")

    # Scan pages for embedded drawings/images and question blocks
    for page_idx, page in enumerate(doc):
        if len(candidates) >= max_items:
            break
        images = page.get_images(full=True)
        drawings = page.get_drawings()
        has_graphics = len(images) > 0 or len(drawings) >= 12
        if not has_graphics:
            continue

        text_dict = page.get_text("dict")
        blocks = text_dict.get("blocks", [])
        page_rect = page.rect

        # Group text blocks by column (comcbt PDFs use 2-column layout)
        mid_x = page_rect.width / 2.0
        for col in (0, 1):
            if len(candidates) >= max_items:
                break
            col_blocks = []
            for b in blocks:
                if b.get("type") != 0:
                    continue
                bx0, by0, bx1, by1 = b["bbox"]
                cx = (bx0 + bx1) / 2.0
                if (col == 0 and cx < mid_x) or (col == 1 and cx >= mid_x):
                    lines_text = []
                    for line in b.get("lines", []):
                        spans_text = "".join(s.get("text", "") for s in line.get("spans", []))
                        if spans_text.strip():
                            lines_text.append(spans_text.strip())
                    if lines_text:
                        col_blocks.append((by0, by1, bx0, bx1, "\n".join(lines_text)))

            col_blocks.sort(key=lambda item: item[0])
            # Find question starts inside this column
            for idx, (y0, y1, x0, x1, txt) in enumerate(col_blocks):
                if len(candidates) >= max_items:
                    break
                m = q_header_re.match(txt)
                if not m:
                    continue
                qnum = int(m.group(1))
                if not (1 <= qnum <= 100):
                    continue

                # Determine bounding region up to next question in same column
                next_y = page_rect.height - 36
                combined_lines = [txt]
                for ny0, ny1, nx0, nx1, ntxt in col_blocks[idx + 1:]:
                    if q_header_re.match(ntxt):
                        next_y = max(y1 + 10, ny0 - 4)
                        break
                    combined_lines.append(ntxt)

                full_txt = "\n".join(combined_lines)
                if not choice_re.search(full_txt):
                    continue

                # Check if there is an image or dense vector drawing inside this question's bbox
                col_x0 = 18 if col == 0 else mid_x - 6
                col_x1 = mid_x + 6 if col == 0 else page_rect.width - 18
                q_bbox = fitz.Rect(col_x0, max(18, y0 - 4), col_x1, min(page_rect.height - 20, next_y))

                has_local_img = any(
                    fitz.Rect(info["bbox"]).intersects(q_bbox)
                    for info in page.get_image_info(xrefs=False)
                )
                has_local_draw = sum(
                    1 for d in drawings if fitz.Rect(d["rect"]).intersects(q_bbox)
                ) >= 6

                if not (has_local_img or has_local_draw):
                    continue

                # Render high-DPI WebP snapshot of the entire question+figure region
                pix = page.get_pixmap(clip=q_bbox, matrix=fitz.Matrix(2.0, 2.0), alpha=False)
                img = Image.open(io.BytesIO(pix.tobytes("png"))).convert("RGB")
                snap_name = f"q{qnum:03d}_p{page_idx + 1}.webp"
                snap_file = out_snap_dir / snap_name
                img.save(str(snap_file), "WEBP", quality=86, method=6)

                # Extract stem and 4 options heuristically
                stem = m.group(2).split("①")[0].strip()
                opts = []
                for sym, nxt in [("①", "②"), ("②", "③"), ("③", "④"), ("④", None)]:
                    if sym in full_txt:
                        after = full_txt.split(sym, 1)[1]
                        part = after.split(nxt, 1)[0] if nxt and nxt in after else after.splitlines()[0]
                        opts.append(re.sub(r"\s+", " ", part).strip() or f"보기 {sym}")
                    else:
                        opts.append(f"스냅샷 보기 {sym}")

                sid, sname, sub_sub = subject_info_for_qnum(qnum)
                digest = hashlib.sha256(f"{pdf_path.name}:{qnum}:{stem}".encode("utf-8")).hexdigest()[:12]
                candidates.append({
                    "subject_id": sid,
                    "subject": sname,
                    "sub_subject": sub_sub,
                    "chapter_id": 1,
                    "chapter_name": "제1장 기출 도해",
                    "exam_track": "written",
                    "level": 3,
                    "year": year_label,
                    "official_source": f"한국산업인력공단 전기기사 ({year_label} {qnum}번)",
                    "question": f"[{year_label} {qnum}번] {stem}" if len(stem) >= 6 else f"[{year_label} {qnum}번] 아래 스냅샷 그림과 문제를 보고 알맞은 답을 고르시오.",
                    "options": opts[:4],
                    "answer": 1,  # To be verified or mapped against teacher PDF answer table
                    "explanation": f"【공식 출처】 {year_label} {qnum}번\n【상세 풀이】 첨부된 기출 도면/수식 스냅샷을 참고하여 핵심 원리를 적용하세요.\n【오답 분석】 문제 스냅샷 내 조건과 단위를 확인하세요.",
                    "source_meta": {
                        "origin_type": "cbt_pdf",
                        "source_name": f"전기기사 기출 PDF ({pdf_path.name})",
                        "source_url": "https://www.comcbt.com/xe/kt"
                    },
                    "media": {
                        "questionImages": [
                            {
                                "url": f"/snapshots/cbt_pdf/{batch_slug}/{snap_name}",
                                "alt": f"{year_label} {qnum}번 문제 도해 스냅샷",
                                "caption": f"{year_label} {qnum}번 원문 스냅샷 ({digest})",
                                "width": img.width,
                                "height": img.height
                            }
                        ],
                        "optionImages": [None, None, None, None],
                        "shuffleLocked": True
                    }
                })
    return candidates


def main():
    parser = argparse.ArgumentParser(description="Extract image-containing 전기기사 questions from CBT PDFs")
    parser.add_argument("--input-dir", default="/Users/kotinet/Documents/comcbt_kt_files")
    parser.add_argument("--out-dir", default="data/staging")
    parser.add_argument("--snap-dir", default="public/snapshots/cbt_pdf")
    parser.add_argument("--max-files", type=int, default=3)
    parser.add_argument("--max-per-file", type=int, default=10)
    args = parser.parse_args()

    in_dir = Path(args.input_dir)
    out_dir = Path(args.out_dir)
    snap_dir = Path(args.snap_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    snap_dir.mkdir(parents=True, exist_ok=True)

    pdfs = sorted(in_dir.glob("전기기사*(교사용).pdf"), reverse=True)[: args.max_files]
    all_candidates = []
    for pdf in pdfs:
        all_candidates.extend(extract_exam_pdf(pdf, snap_dir, max_items=args.max_per_file))

    out_file = out_dir / "pdf_candidates.json"
    out_file.write_text(json.dumps(all_candidates, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"✅ Extracted {len(all_candidates)} PDF snapshot candidates from {len(pdfs)} files -> {out_file}")


if __name__ == "__main__":
    main()
