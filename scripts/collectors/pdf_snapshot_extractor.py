#!/usr/bin/env python3
"""
HaruElec v4.0 - Domestic CBT PDF Snapshot Extractor
Pairs Student PDF (unspoiled question + diagram snapshot) with Teacher PDF (verified answers + answerImage snapshot)
and Explanation PDF (community explanations + explanationImages snapshot)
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
    """Map Q-Net question number (1..100) to subject & sub_subject (Q61-70: 제어공학, Q71-80: 회로이론)."""
    for start, end, sid, sname, sub in SUBJECT_BY_RANGE:
        if start <= qnum <= end:
            if sid == 4:
                return sid, sname, ("제어공학" if qnum <= 70 else "회로이론")
            return sid, sname, sub
    return 1, "전기자기학", "전기자기학"


def parse_year_label(filename: str) -> str:
    m = re.search(r"(20\d{2})(\d{2})(\d{2})", filename)
    if m:
        y, mo, _ = m.groups()
        round_num = "1" if int(mo) <= 3 else ("2" if int(mo) <= 6 else "3")
        return f"{y}년 {round_num}회 기출"
    return "국내 CBT 기출"


def parse_teacher_answers(teacher_doc: fitz.Document) -> dict:
    """Extract verified 1-based answers (1..4) for Q1..Q100 from teacher PDF."""
    answers = {}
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


def has_all_four_choices(txt: str) -> bool:
    return (
        ("①" in txt or "❶" in txt)
        and ("②" in txt or "❷" in txt)
        and ("③" in txt or "❸" in txt)
        and ("④" in txt or "❹" in txt)
    )


def parse_stem_and_options(full_txt: str, qnum: int):
    """Extract full multi-line stem and 4 options starting from the LAST ①..②..③..④ sequence."""
    body = re.sub(rf"^{qnum}\.\s*", "", full_txt, count=1).strip()
    norm = (
        body.replace("❶", "①")
        .replace("❷", "②")
        .replace("❸", "③")
        .replace("❹", "④")
    )
    # Find the last ① that precedes ②, ③, ④
    opt_pattern = re.compile(r"①\s*(.*?)\s*②\s*(.*?)\s*③\s*(.*?)\s*④\s*(.*)$", re.DOTALL)
    # Search from the last occurrence of ① before ②
    matches = list(re.finditer(r"①", norm))
    chosen_match = None
    for m in reversed(matches):
        sub = norm[m.start():]
        om = opt_pattern.match(sub)
        if om:
            chosen_match = (m.start(), om)
            break

    if chosen_match:
        split_pos, om = chosen_match
        stem = re.sub(r"\s+", " ", norm[:split_pos]).strip()
        opts = [re.sub(r"\s+", " ", om.group(i)).strip() or f"스냅샷 보기 {sym}" for i, sym in enumerate(["①", "②", "③", "④"], start=1)]
    else:
        stem = re.sub(r"\s+", " ", norm.split("①")[0]).strip()
        opts = ["스냅샷 보기 ①", "스냅샷 보기 ②", "스냅샷 보기 ③", "스냅샷 보기 ④"]
    return stem, opts


def find_question_bbox_map(doc: fitz.Document):
    """Map qnum -> (page_idx, fitz.Rect, full_txt, stem, has_visual)."""
    result = {}
    q_header_re = re.compile(r"^(\d{1,3})\.\s+(.+)", re.DOTALL)

    for page_idx, page in enumerate(doc):
        drawings = page.get_drawings()
        img_infos = page.get_image_info(xrefs=False)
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
                        txt_joined = "\n".join(lines_text)
                        if txt_joined.startswith("전자문제집 CBT") or txt_joined.startswith("최강 자격증"):
                            continue
                        col_blocks.append((by0, by1, bx0, bx1, txt_joined))

            col_blocks.sort(key=lambda item: item[0])
            col_x0 = 18.0 if col == 0 else mid_x - 6.0
            col_x1 = mid_x + 6.0 if col == 0 else page_rect.width - 18.0

            # Identify all question header indices in this column
            q_starts = [i for i, (_, _, _, _, t) in enumerate(col_blocks) if q_header_re.match(t)]

            for pos_idx, start_i in enumerate(q_starts):
                y0, y1, _, _, txt = col_blocks[start_i]
                m = q_header_re.match(txt)
                if not m:
                    continue
                qnum = int(m.group(1))
                if not (1 <= qnum <= 100) or qnum in result:
                    continue

                end_i = q_starts[pos_idx + 1] if pos_idx + 1 < len(q_starts) else len(col_blocks)
                q_text_blocks = col_blocks[start_i:end_i]
                full_txt = "\n".join(b[4] for b in q_text_blocks)

                # Must contain all 4 choices completely inside this column block (reject column-split questions)
                if not has_all_four_choices(full_txt):
                    continue

                prev_text_bottom = col_blocks[start_i - 1][1] if start_i > 0 else 44.0
                next_text_top = col_blocks[end_i][0] if end_i < len(col_blocks) else (page_rect.height - 28.0)
                block_bottom = max(b[1] for b in q_text_blocks)

                # Initial tight text box bounded strictly between previous and next questions
                crop_top = max(prev_text_bottom + 2.0, y0 - 6.0)
                crop_bot = min(next_text_top - 2.0, max(block_bottom + 8.0, next_text_top - 4.0))

                # Expand slightly for inline equations/figures within this question's exclusive vertical band
                search_band = fitz.Rect(col_x0, max(prev_text_bottom + 1.0, y0 - 24.0), col_x1, min(next_text_top - 1.0, block_bottom + 24.0))
                has_local_img = False
                for info in img_infos:
                    ir = fitz.Rect(info["bbox"])
                    if ir.intersects(search_band) and ir.height < 360:
                        # Only include if image center is inside our exclusive vertical band (avoid neighbor bleed)
                        icy = (ir.y0 + ir.y1) / 2.0
                        if search_band.y0 <= icy <= search_band.y1:
                            has_local_img = True
                            crop_top = min(crop_top, max(prev_text_bottom + 1.0, ir.y0 - 3.0))
                            crop_bot = max(crop_bot, min(next_text_top - 1.0, ir.y1 + 4.0))

                draw_count = 0
                for d in drawings:
                    dr = fitz.Rect(d["rect"])
                    if dr.intersects(search_band) and dr.height < 360:
                        dcy = (dr.y0 + dr.y1) / 2.0
                        if search_band.y0 <= dcy <= search_band.y1:
                            draw_count += 1
                            crop_top = min(crop_top, max(prev_text_bottom + 1.0, dr.y0 - 3.0))
                            crop_bot = max(crop_bot, min(next_text_top - 1.0, dr.y1 + 4.0))

                has_local_draw = draw_count >= 6
                q_bbox = fitz.Rect(col_x0, max(24.0, crop_top), col_x1, min(page_rect.height - 22.0, crop_bot))
                stem, _ = parse_stem_and_options(full_txt, qnum)
                result[qnum] = (page_idx, q_bbox, full_txt, stem, has_local_img or has_local_draw)
    return result


def find_explanation_bbox_map(exp_doc: fitz.Document):
    """Map qnum -> (exp_text, page_idx, exp_bbox) cropping the actual <문제 해설> block."""
    if exp_doc is None:
        return {}

    text_map = {}
    full_text = "\n".join(p.get_text("text") for p in exp_doc)
    for blk in re.split(r"(?m)^(?=\d{1,3}\.\s)", full_text):
        m = re.match(r"^(\d{1,3})\.\s", blk)
        if not m or "<문제 해설>" not in blk:
            continue
        qnum = int(m.group(1))
        if 1 <= qnum <= 100:
            exp_part = blk.split("<문제 해설>", 1)[1].strip()
            exp_clean = re.sub(r"\n{3,}", "\n\n", exp_part).strip()
            if exp_clean:
                text_map[qnum] = exp_clean[:900]

    bbox_map = {}
    q_header_re = re.compile(r"^(\d{1,3})\.\s+")
    for page_idx, page in enumerate(exp_doc):
        text_dict = page.get_text("dict")
        page_rect = page.rect
        mid_x = page_rect.width / 2.0
        for col in (0, 1):
            col_blocks = []
            for b in text_dict.get("blocks", []):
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
                        t = "\n".join(lines_text)
                        if not t.startswith("전자문제집 CBT"):
                            col_blocks.append((by0, by1, t))
            col_blocks.sort(key=lambda x: x[0])
            col_x0 = 18.0 if col == 0 else mid_x - 6.0
            col_x1 = mid_x + 6.0 if col == 0 else page_rect.width - 18.0
            q_starts = [i for i, (_, _, t) in enumerate(col_blocks) if q_header_re.match(t)]
            for pos_idx, start_i in enumerate(q_starts):
                m = q_header_re.match(col_blocks[start_i][2])
                qnum = int(m.group(1))
                if qnum not in text_map or qnum in bbox_map:
                    continue
                end_i = q_starts[pos_idx + 1] if pos_idx + 1 < len(q_starts) else len(col_blocks)
                chunk = col_blocks[start_i:end_i]
                exp_marker_idx = next((idx for idx, b in enumerate(chunk) if "<문제 해설>" in b[2]), None)
                if exp_marker_idx is None:
                    continue
                exp_top = max(24.0, chunk[exp_marker_idx][0] - 4.0)
                exp_bot = min(page_rect.height - 22.0, chunk[-1][1] + 6.0)
                if exp_bot - exp_top >= 30.0:
                    bbox_map[qnum] = (page_idx, fitz.Rect(col_x0, exp_top, col_x1, exp_bot))

    result = {}
    for qnum, txt in text_map.items():
        result[qnum] = (txt, bbox_map.get(qnum))
    return result


def crop_webp(page: fitz.Page, bbox: fitz.Rect, out_path: Path):
    pix = page.get_pixmap(clip=bbox, matrix=fitz.Matrix(2.0, 2.0), alpha=False)
    img = Image.open(io.BytesIO(pix.tobytes("png"))).convert("RGB")
    img.save(str(out_path), "WEBP", quality=84, method=6)
    return img.width, img.height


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
    exp_meta_map = find_explanation_bbox_map(exp_doc)

    year_label = parse_year_label(teacher_pdf.name)
    batch_slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", teacher_pdf.stem.replace("(교사용)", ""))[:40]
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
        sid, sname, sub_sub = subject_info_for_qnum(qnum)
        if per_subject_count.get(sid, 0) >= max_per_subject:
            continue
        per_subject_count[sid] = per_subject_count.get(sid, 0) + 1

        q_snap_name = f"q{qnum:03d}_stem.webp"
        q_snap_path = out_snap_dir / q_snap_name
        w, h = crop_webp(student_doc[s_page_idx], s_bbox, q_snap_path)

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

        _, opts = parse_stem_and_options(full_txt, qnum)
        ans_num = answers[qnum]
        digest = hashlib.sha256(f"{teacher_pdf.name}:{qnum}:{stem}".encode("utf-8")).hexdigest()[:10]
        clean_stem = stem if len(stem) >= 6 else "아래 문제 스냅샷 그림 및 수식을 보고 알맞은 답을 고르시오."

        comm_exp_text, exp_loc = exp_meta_map.get(qnum, (None, None))
        comm_exp_snap = None
        if exp_doc is not None and exp_loc is not None:
            e_page_idx, e_bbox = exp_loc
            e_snap_name = f"q{qnum:03d}_exp.webp"
            e_snap_path = out_snap_dir / e_snap_name
            ew, eh = crop_webp(exp_doc[e_page_idx], e_bbox, e_snap_path)
            comm_exp_snap = {
                "url": f"/snapshots/cbt_pdf/{batch_slug}/{e_snap_name}",
                "alt": f"{year_label} {qnum}번 커뮤니티 해설집 스냅샷",
                "caption": f"{year_label} {qnum}번 해설집 스냅샷",
                "width": ew,
                "height": eh,
            }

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
    parser.add_argument("--max-per-file", type=int, default=15)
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
