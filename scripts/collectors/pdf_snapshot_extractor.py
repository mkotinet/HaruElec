#!/usr/bin/env python3
"""
HaruElec v4.0 - Domestic CBT PDF Snapshot Extractor
Pairs Student PDF (unspoiled question + diagram snapshot) with Teacher PDF (verified answers + answerImage snapshot)
from local PDF archives (/Users/kotinet/Documents/comcbt_kt_files).
"""

import argparse
import hashlib
import io
import json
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

FILLED_CHOICE_MAP = {"❶": 1, "❷": 2, "❸": 3, "❹": 4}
CIRCLE_CHOICE_MAP = {"①": 1, "②": 2, "③": 3, "④": 4}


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


def parse_teacher_answers(teacher_doc: fitz.Document) -> dict:
    """Extract verified 1-based answers (1..4) for Q1..Q100 from teacher PDF."""
    answers = {}
    # 1. Check inline filled circles ❶❷❸❹ per question
    full_text = "\n".join(p.get_text("text") for p in teacher_doc)
    q_blocks = re.split(r"(?m)^(?=\d{1,3}\.\s)", full_text)
    for blk in q_blocks:
        m = re.match(r"^(\d{1,3})\.\s", blk)
        if not m:
            continue
        qnum = int(m.group(1))
        if not (1 <= qnum <= 100):
            continue
        for sym, num in FILLED_CHOICE_MAP.items():
            if sym in blk:
                answers[qnum] = num
                break

    # 2. Parse answer table on last page (handles rows of 1..10 followed by ①..④)
    last_lines = [ln.strip() for ln in teacher_doc[-1].get_text("text").splitlines() if ln.strip()]
    i = 0
    while i < len(last_lines):
        if last_lines[i].isdigit():
            nums = []
            j = i
            while j < len(last_lines) and last_lines[j].isdigit() and len(nums) < 10:
                nums.append(int(last_lines[j]))
                j += 1
            if len(nums) >= 5 and j + len(nums) <= len(last_lines):
                syms = last_lines[j : j + len(nums)]
                if all(s in CIRCLE_CHOICE_MAP for s in syms):
                    for qn, sym in zip(nums, syms):
                        answers.setdefault(qn, CIRCLE_CHOICE_MAP[sym])
                    i = j + len(nums)
                    continue
        i += 1
    return answers


def find_question_bbox_map(doc: fitz.Document):
    """Map qnum -> (page_idx, fitz.Rect, full_txt, stem, has_visual)."""
    result = {}
    q_header_re = re.compile(r"^(\d{1,3})\.\s+(.+)", re.DOTALL)
    choice_re = re.compile(r"[①②③④❶❷❸❹]")

    for page_idx, page in enumerate(doc):
        images = page.get_images(full=True)
        drawings = page.get_drawings()
        text_dict = page.get_text("dict")
        blocks = text_dict.get("blocks", [])
        page_rect = page.rect
        mid_x = page_rect.width / 2.0

        for col in (0, 1):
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
            for idx, (y0, y1, x0, x1, txt) in enumerate(col_blocks):
                m = q_header_re.match(txt)
                if not m:
                    continue
                qnum = int(m.group(1))
                if not (1 <= qnum <= 100) or qnum in result:
                    continue

                next_y = page_rect.height - 36
                combined_lines = [txt]
                for ny0, ny1, nx0, nx1, ntxt in col_blocks[idx + 1 :]:
                    if q_header_re.match(ntxt) or ntxt.startswith("전자문제집 CBT"):
                        next_y = max(y1 + 10, ny0 - 4)
                        break
                    combined_lines.append(ntxt)

                full_txt = "\n".join(combined_lines)
                if not choice_re.search(full_txt):
                    continue

                col_x0 = 18 if col == 0 else mid_x - 6
                col_x1 = mid_x + 6 if col == 0 else page_rect.width - 18
                q_bbox = fitz.Rect(col_x0, max(24, y0 - 4), col_x1, min(page_rect.height - 24, next_y))

                has_local_img = any(
                    fitz.Rect(info["bbox"]).intersects(q_bbox)
                    for info in page.get_image_info(xrefs=False)
                )
                has_local_draw = sum(
                    1 for d in drawings if fitz.Rect(d["rect"]).intersects(q_bbox)
                ) >= 6

                stem = re.split(r"[①❶]", m.group(2))[0]
                stem = re.sub(r"\s+", " ", stem).strip()
                result[qnum] = (page_idx, q_bbox, full_txt, stem, has_local_img or has_local_draw)
    return result


def crop_webp(page: fitz.Page, bbox: fitz.Rect, out_path: Path):
    pix = page.get_pixmap(clip=bbox, matrix=fitz.Matrix(2.0, 2.0), alpha=False)
    img = Image.open(io.BytesIO(pix.tobytes("png"))).convert("RGB")
    img.save(str(out_path), "WEBP", quality=82, method=6)
    return img.width, img.height


def extract_explanation_map(exp_doc: fitz.Document, snap_dir: Path, batch_slug: str, year_label: str) -> dict:
    """Extract explanation text & snapshot bbox per question number from (해설집).pdf."""
    exp_map = {}
    if exp_doc is None:
        return exp_map

    full_text = "\n".join(p.get_text("text") for p in exp_doc)
    blocks = re.split(r"(?m)^(?=\d{1,3}\.\s)", full_text)
    for blk in blocks:
        m = re.match(r"^(\d{1,3})\.\s", blk)
        if not m:
            continue
        qnum = int(m.group(1))
        if not (1 <= qnum <= 100) or "<문제 해설>" not in blk:
            continue
        exp_part = blk.split("<문제 해설>", 1)[1].strip()
        exp_clean = re.sub(r"\n{3,}", "\n\n", exp_part).strip()
        if exp_clean:
            exp_map[qnum] = exp_clean[:900]

    # Also capture snapshot of the question+explanation block from 해설집 PDF when it fits cleanly on a column
    exp_bbox_map = find_question_bbox_map(exp_doc)
    out_snap_dir = snap_dir / batch_slug
    out_snap_dir.mkdir(parents=True, exist_ok=True)
    result = {}
    for qnum, txt in exp_map.items():
        snap_obj = None
        if qnum in exp_bbox_map:
            page_idx, bbox, _, _, _ = exp_bbox_map[qnum]
            snap_name = f"q{qnum:03d}_exp.webp"
            snap_path = out_snap_dir / snap_name
            w, h = crop_webp(exp_doc[page_idx], bbox, snap_path)
            snap_obj = {
                "url": f"/snapshots/cbt_pdf/{batch_slug}/{snap_name}",
                "alt": f"{year_label} {qnum}번 커뮤니티 해설집 스냅샷",
                "caption": f"{year_label} {qnum}번 해설집 스냅샷",
                "width": w,
                "height": h,
            }
        result[qnum] = (txt, snap_obj)
    return result


def extract_exam_pair(teacher_pdf: Path, snap_dir: Path, max_items: int = 12):
    student_pdf = teacher_pdf.with_name(teacher_pdf.name.replace("(교사용)", "(학생용)"))
    exp_pdf = teacher_pdf.with_name(teacher_pdf.name.replace("(교사용)", "(해설집)"))
    teacher_doc = fitz.open(str(teacher_pdf))
    student_doc = fitz.open(str(student_pdf)) if student_pdf.exists() else None
    exp_doc = fitz.open(str(exp_pdf)) if exp_pdf.exists() else None
    if student_doc is None:
        return []

    answers = parse_teacher_answers(teacher_doc)
    student_map = find_question_bbox_map(student_doc)
    teacher_map = find_question_bbox_map(teacher_doc)

    year_label = parse_year_label(teacher_pdf.name)
    batch_slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", teacher_pdf.stem.replace("(교사용)", ""))[:40]
    exp_data = extract_explanation_map(exp_doc, snap_dir, batch_slug, year_label)
    out_snap_dir = snap_dir / batch_slug
    out_snap_dir.mkdir(parents=True, exist_ok=True)

    candidates = []
    per_subject_count = {}
    max_per_subject = max(2, max_items // 4)
    for qnum in sorted(student_map.keys()):
        if len(candidates) >= max_items:
            break
        if qnum not in answers:
            continue
        s_page_idx, s_bbox, full_txt, stem, has_visual = student_map[qnum]
        if not has_visual:
            continue
        sid_check, _, _ = subject_info_for_qnum(qnum)
        if per_subject_count.get(sid_check, 0) >= max_per_subject:
            continue
        per_subject_count[sid_check] = per_subject_count.get(sid_check, 0) + 1

        # Capture clean unspoiled question+figure snapshot from Student PDF
        q_snap_name = f"q{qnum:03d}_stem.webp"
        q_snap_path = out_snap_dir / q_snap_name
        w, h = crop_webp(student_doc[s_page_idx], s_bbox, q_snap_path)

        # Capture verified answer-marked snapshot from Teacher PDF
        answer_img_obj = None
        if qnum in teacher_map:
            t_page_idx, t_bbox, _, _, _ = teacher_map[qnum]
            a_snap_name = f"q{qnum:03d}_ans.webp"
            a_snap_path = out_snap_dir / a_snap_name
            aw, ah = crop_webp(teacher_doc[t_page_idx], t_bbox, a_snap_path)
            answer_img_obj = {
                "url": f"/snapshots/cbt_pdf/{batch_slug}/{a_snap_name}",
                "alt": f"{year_label} {qnum}번 교사용 정답 스냅샷",
                "caption": f"{year_label} {qnum}번 정답 표시(교사용) 스냅샷",
                "width": aw,
                "height": ah,
            }

        opts = []
        for sym, nxt in [("①", "②"), ("②", "③"), ("③", "④"), ("④", None)]:
            if sym in full_txt:
                after = full_txt.split(sym, 1)[1]
                lines_after = after.splitlines()
                part = after.split(nxt, 1)[0] if nxt and nxt in after else (lines_after[0] if lines_after else "")
                cleaned = re.sub(r"\s+", " ", part).strip()
                opts.append(cleaned if cleaned else f"스냅샷 보기 {sym}")
            else:
                opts.append(f"스냅샷 보기 {sym}")

        sid, sname, sub_sub = subject_info_for_qnum(qnum)
        ans_num = answers[qnum]
        digest = hashlib.sha256(f"{teacher_pdf.name}:{qnum}:{stem}".encode("utf-8")).hexdigest()[:10]
        clean_stem = stem if len(stem) >= 6 else "아래 문제 스냅샷 그림 및 수식을 보고 알맞은 답을 고르시오."
        comm_exp_text, comm_exp_snap = exp_data.get(qnum, (None, None))
        detail_text = (
            comm_exp_text
            if comm_exp_text
            else f"정답은 {ans_num}번({opts[ans_num - 1]})입니다. 첨부된 문제 원문 및 정답 스냅샷의 회로도·수식 조건을 대조하여 확인하세요."
        )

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
            "question": f"[{year_label} {qnum}번] {clean_stem}",
            "options": opts[:4],
            "answer": ans_num,
            "explanation": (
                f"【공식 출처】 한국산업인력공단 전기기사 {year_label} {qnum}번\n"
                f"【상세 풀이】 {detail_text}\n"
                f"【오답 분석】 정답은 {ans_num}번({opts[ans_num - 1]})이며, 나머지 보기는 계수·단위·조건이 다릅니다."
            ),
            "source_meta": {
                "origin_type": "cbt_pdf",
                "source_name": f"전자문제집 CBT ({year_label})",
                "source_url": "https://www.comcbt.com/xe/kt",
            },
            "media": {
                "questionImages": [
                    {
                        "url": f"/snapshots/cbt_pdf/{batch_slug}/{q_snap_name}",
                        "alt": f"{year_label} {qnum}번 문제 및 그림 스냅샷",
                        "caption": f"{year_label} {qnum}번 원문 스냅샷 ({digest})",
                        "width": w,
                        "height": h,
                    }
                ],
                "optionImages": [None, None, None, None],
                **({"answerImage": answer_img_obj} if answer_img_obj else {}),
                **({"explanationImages": [comm_exp_snap]} if comm_exp_snap else {}),
                "shuffleLocked": True,
            },
        })
    return candidates


def main():
    parser = argparse.ArgumentParser(description="Extract image-containing 전기기사 questions from CBT PDFs")
    parser.add_argument("--input-dir", default="/Users/kotinet/Documents/comcbt_kt_files")
    parser.add_argument("--out-dir", default="data/staging")
    parser.add_argument("--snap-dir", default="public/snapshots/cbt_pdf")
    parser.add_argument("--max-files", type=int, default=4)
    parser.add_argument("--max-per-file", type=int, default=12)
    args = parser.parse_args()

    in_dir = Path(args.input_dir)
    out_dir = Path(args.out_dir)
    snap_dir = Path(args.snap_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    snap_dir.mkdir(parents=True, exist_ok=True)

    pdfs = sorted(in_dir.glob("전기기사*(교사용).pdf"), reverse=True)[: args.max_files]
    all_candidates = []
    for pdf in pdfs:
        all_candidates.extend(extract_exam_pair(pdf, snap_dir, max_items=args.max_per_file))

    out_file = out_dir / "pdf_candidates.json"
    out_file.write_text(json.dumps(all_candidates, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"✅ Extracted {len(all_candidates)} verified PDF snapshot candidates from {len(pdfs)} exam pairs -> {out_file}")


if __name__ == "__main__":
    main()
