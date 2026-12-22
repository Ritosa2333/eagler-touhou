#!/usr/bin/env python3
"""Fit UTF-8 TH03 dialogue to original VM cells; emit text, never glyphs."""

import argparse
from collections import defaultdict
from dataclasses import dataclass
from difflib import SequenceMatcher
from functools import lru_cache
import json
from pathlib import Path
import re
import struct
import subprocess
import unicodedata


CHARACTERS = ("reimu", "mima", "marisa", "ellen", "kotohime", "kana",
              "rikako", "chiyuri", "yumemi")
NAMES = (
    (r"(?:博麗 *)?[靈霊]夢", "灵梦", "靈夢"),
    (r"魅 *魔", "魅魔", "魅魔"),
    (r"(?:霧雨 *)?魔理沙", "魔理沙", "魔理沙"),
    ("エレン", "爱莲", "愛蓮"),
    ("小[兎兔]姫", "小兔姬", "小兔姬"),
    ("カナ(?:・アナベラル)?", "卡娜", "卡娜"),
    (r"(?:朝倉 *)?理[香華]子", "理香子", "理香子"),
    (r"(?:北白河 *)?ちゆり", "千百合", "千百合"),
    (r"(?:岡崎 *)?夢美", "梦美", "夢美"),
    (r"\?+", "？？？", "？？？"),
)
SPEAKER = re.compile(r"^\s*(" + "|".join(name[0] for name in NAMES) + r")\s*[:：]")
NOTES = re.compile(r"<ref\b[^>]*>.*?</ref>|<ref\b[^>]*/>", re.S | re.I)
TAGS = re.compile(r"</?\w+\b[^>]*>")
CLOSING = "，。！？；：、）》」』】〕〉’”％…,.!?;:)]}"
OPENING = "（「『【《〔〈‘“([{"


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def clean(text):
    text = TAGS.sub("", NOTES.sub("", text))
    text = re.sub(r"(?m)^jaw\s*\n[^\n]*\nzhw\s*\n[^\n]*", "", text)
    text = re.sub(r"^\s*BGM\s*[:：].*$", "", text, flags=re.M | re.I)
    text = re.sub(r"\{\{[旧舊]作表情\|[^{}]*\}\}", "", text)
    text = re.sub(r"\{\{卡娜\}\}", "卡娜", text)
    text = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]*)\]\]", r"\1", text)
    if "{{" in text or "}}" in text:
        raise ValueError(f"unresolved Wiki template: {text!r}")
    return text.replace("'''", "").replace("''", "").strip()


def speaker(text):
    return SPEAKER.match(text.replace("　", " ").replace("？", "?"))


def normalize(text):
    return "".join(c.lower() for c in unicodedata.normalize("NFKC", text)
                   if c.isalnum())


def source_cells(text, count):
    # The Japanese author catalog can use two halfwidth characters in one cell.
    raw = text.encode("cp932")
    if len(raw) != count * 2:
        raise ValueError(f"unexpected source length: {text!r}")
    return [raw[i:i+2].decode("cp932") for i in range(0, len(raw), 2)]


@dataclass
class Row:
    cells: list
    start: int
    end: int
    text: str
    x: int = 0
    y: int = 0


def script_rows(script, messages):
    rows = []
    offset = 0
    previous = None
    for run in script["runs"]:
        count = run["glyphs"]
        cells = source_cells(messages[run["id"]]["text"], count)
        x, y = run["first"]
        for cell in cells:
            if previous and (x, y) == (previous[0] + 16, previous[1]):
                rows[-1].cells.append(cell)
                rows[-1].end += 1
                rows[-1].text += cell
            else:
                rows.append(Row([cell], offset, offset + 1, cell, x, y))
            previous = x, y
            offset += 1
            x += 16
            if x == 560:
                x, y = 144, y + 16
        if list(previous) != run["last"]:
            raise ValueError(f"{run['id']}: unexpected cursor geometry")
    return rows


def localized_speaker(match, locale):
    label = match[1]
    for pattern, hans, hant in NAMES:
        if re.fullmatch(pattern, label):
            return (hans if locale == "zh-CN" else hant) + "："
    raise ValueError(label)


def split_centered(text):
    """Do not flow ordinary dialogue into the lines of an inset caption."""
    text = NOTES.sub("", text)
    parts = []
    offset = 0
    for match in re.finditer(r"<center>(.*?)</center>", text, re.I | re.S):
        before = clean(text[offset:match.start()])
        caption = clean(match[1])
        if before.endswith(("“", "”", "「", "『")):
            caption = before[-1] + caption
            before = before[:-1].rstrip()
        if before:
            parts.append((False, before))
        if caption:
            parts.append((True, caption))
        offset = match.end()
    tail = clean(text[offset:])
    if tail:
        parts.append((False, tail))
    return parts


def dialogue_groups(lines, locale):
    groups = []
    for line in lines:
        ja = split_centered(line["ja-JP"])
        zh = split_centered(line[locale])
        if [center for center, _ in ja] != [center for center, _ in zh]:
            ja, zh = [(False, clean(line["ja-JP"]))], [(False, clean(line[locale]))]
        for (center, ja_text), (_, zh_text) in zip(ja, zh, strict=True):
            ja_parts = [s for s in re.split(r"\n\s*\n", ja_text) if s.strip()]
            zh_parts = [s for s in re.split(r"\n\s*\n", zh_text) if s.strip()]
            if len(ja_parts) != len(zh_parts):
                ja_parts, zh_parts = [ja_text], [zh_text]
            groups.extend((a, b, center) for a, b in zip(ja_parts, zh_parts, strict=True))
    return groups


def match_script(rows, groups):
    source = []
    positions = []
    for i, row in enumerate(rows):
        match = speaker(row.text)
        start = match.end() if match else 0
        position = 0
        for j, cell in enumerate(row.cells):
            for k, c in enumerate(cell):
                norm = normalize(c) if position + k >= start else ""
                source.extend(norm)
                positions.extend([(i, j)] * len(norm))
            position += len(cell)
    reference = []
    group_ids = []
    for i, (ja, _, _) in enumerate(groups):
        norm = normalize(ja)
        reference.extend(norm)
        group_ids.extend([i] * len(norm))
    matches = defaultdict(list)
    for src, ref, n in SequenceMatcher(None, source, reference, autojunk=False).get_matching_blocks():
        for index in range(n):
            matches[group_ids[ref + index]].append(positions[src + index])
    return matches, len(source), len(reference)


@dataclass(frozen=True)
class Slot:
    start: int
    end: int
    weight: int


def speaker_cells(row):
    match = speaker(row.text)
    length = match.end() if match else 0
    for i, cell in enumerate(row.cells):
        if length <= 0:
            return i
        length -= len(cell)
    return len(row.cells)


def slots_for_script(rows, matches):
    occupied = defaultdict(lambda: defaultdict(list))
    for group, positions in matches.items():
        for row, cell in positions:
            occupied[row][group].append(cell)
    slots = defaultdict(list)
    for i, row in enumerate(rows):
        groups = list(occupied[i].items())
        start = speaker_cells(row)
        for j, (group, positions) in enumerate(groups):
            if j == 0:
                while start < positions[0] and row.cells[start].isspace():
                    start += 1
            end = groups[j + 1][1][0] if j + 1 < len(groups) else len(row.cells)
            if start < end:
                slots[group].append(Slot(row.start + start, row.start + end, len(set(positions))))
            start = end
    return slots


def flatten(text):
    return "".join(part.strip() for part in clean(text).splitlines())


def word_boundaries(texts, locale):
    # ICU's Chinese word dictionary works for both scripts. Compute all boundaries in one process.
    code = """
        import {readFileSync} from 'node:fs';
        const segmenter = new Intl.Segmenter(process.argv[1], {granularity:'word'});
        const texts = JSON.parse(readFileSync(0, 'utf8'));
        process.stdout.write(JSON.stringify(texts.map(text => {
            let offset = 0;
            return Array.from(segmenter.segment(text), ({segment}) => offset += Array.from(segment).length);
        })));
    """
    texts = list(dict.fromkeys(texts))
    output = subprocess.run(["node", "--input-type=module", "-e", code, locale],
                            input=json.dumps(texts), stdout=subprocess.PIPE, text=True, check=True)
    return dict(zip(texts, map(set, json.loads(output.stdout)), strict=True))


class FontMetrics:
    def __init__(self, path):
        from fontTools.ttLib import TTFont
        with TTFont(path, fontNumber=0, lazy=True) as font:
            units = font["head"].unitsPerEm
            self.advances = {
                chr(code): max(1, min(16, (font["hmtx"][name][0] * 16 + units // 2) // units))
                for code, name in font.getBestCmap().items()
            }

    @lru_cache(maxsize=8192)
    def width(self, text):
        return sum(self.advances[char] for char in text)


def allowed_break(text, end, words):
    return (end == len(text) or end == 0 or
            (text[end] not in CLOSING and text[end - 1] not in OPENING
             and (not words or end in words)))


def wrap(text, slots, font, boundaries, preferred=()):
    """Balance line breaks without dropping text or changing a VM boundary."""
    if not slots:
        return []
    weights = sum(slot.weight for slot in slots)
    capacities = [(slot.end - slot.start) * 16 for slot in slots]
    breaks = {index for index in range(len(text) + 1) if allowed_break(text, index, boundaries)}
    residuals = {0: (0.0, [])}
    for i, slot in enumerate(slots):
        next_residuals = {}
        for start, (cost, parts) in residuals.items():
            ends = (len(text),) if i == len(slots) - 1 else range(start, len(text) + 1)
            for end in ends:
                if end not in breaks:
                    continue
                fragment = text[start:end]
                width = font.width(fragment)
                excess = max(0, width / capacities[i] - 1)
                ideal = len(text) * slot.weight / weights
                score = cost + excess * excess * 500 + (len(fragment) - ideal)**2 / max(4, ideal)
                if fragment and end in preferred:
                    score -= 4
                if not fragment and ideal >= 2:
                    score += 4
                if end not in next_residuals or score < next_residuals[end][0]:
                    next_residuals[end] = score, parts + [fragment.strip()]
        residuals = next_residuals
    return residuals[len(text)][1]


def layout_lines(lines, slots, font, boundaries, caption=False):
    # Keep editorial line breaks when the original scene already has matching
    # rows. Otherwise fit the text into the original rows using natural breaks.
    preferred, text = [], "".join(lines)
    for line in lines[:-1]:
        preferred.append(len(line) + (preferred[-1] if preferred else 0))
    words = boundaries.get(text, ())
    if len(lines) == len(slots) and all(allowed_break(text, point, words) for point in preferred) and all(
        font.width(line) <= 16 * (slot.end - slot.start) for line, slot in zip(lines, slots, strict=True)
    ):
        return lines
    if caption and len(lines) < len(slots):
        # Keep a short heading on one row even when the underlying language
        # needed two. Use the nearby source rows with the widest text area.
        parts = iter(lines)
        candidates = sorted(sorted(range(len(slots)),
                            key=lambda i: (slots[i].weight, slots[i].end - slots[i].start),
                            reverse=True)[:len(lines)])
        if all(font.width(line) <= 16 * (slots[i].end - slots[i].start)
               for i, line in zip(candidates, lines, strict=True)):
            return [next(parts) if i in candidates else "" for i in range(len(slots))]
    return wrap(text, slots, font, words, preferred)


def text_script(script, messages, lines, locale, font, author, edits, boundaries):
    rows = script_rows(script, messages)
    groups = dialogue_groups(lines, locale)
    matches, source_count, reference_count = match_script(rows, groups)
    slots = slots_for_script(rows, matches)
    result = [None] * rows[-1].end
    spans = []
    draft = []

    def place(text, slot, center=False):
        key = f"{script['id']}.cells.{slot.start:05}.{slot.end:05}"
        text = edits.pop(key, text)
        author[key] = text
        if center and text:
            inset = max(0, ((slot.end - slot.start) * 16 - font.width(text)) // (2 * font.width(" ")))
            text = " " * inset + text
        count = slot.end - slot.start
        if font.width(text) > 1.28 * 16 * count:
            row = next(row for row in rows if row.start <= slot.start < row.end)
            draft.append({"id": key, "compressed": text, "original": "".join(
                row.cells[slot.start - row.start:slot.end - row.start]),
                "x": row.x + (slot.start - row.start) * 16, "y": row.y, "cells": count})
        spans.append((slot.start, count, text))
        result[slot.start:slot.end] = [True] * count

    for row in rows:
        match = speaker(row.text)
        if match:
            place(localized_speaker(match, locale), Slot(row.start, row.start + speaker_cells(row), 1))
    for i, (ja, zh, caption) in enumerate(groups):
        if not slots[i]:
            if normalize(ja):
                draft.append({"unmapped": ja})
            continue
        lines = [part.strip() for part in clean(zh).splitlines() if part.strip()]
        for fragment, slot in zip(layout_lines(lines, slots[i], font, boundaries, caption), slots[i], strict=True):
            place(fragment, slot, caption)
    for row in rows:
        start = speaker_cells(row)
        tail = "".join(row.cells[start:])
        labels = {"ＥＮＤ": "完", "る～こと：": "留琴：",
                  "達者でね。": "保重。"}
        if tail.strip() in labels and all(cell is None for cell in result[row.start + start:row.end]):
            while row.cells[start].isspace():
                start += 1
            place(labels[tail.strip()], Slot(row.start + start, row.end, 1))
        if any(cell is None and normalize(source)
               for cell, source in zip(result[row.start + start:row.end], row.cells[start:], strict=True)):
            draft.append({"sourceRowNotFullyMapped": row.text})

    return (len(result), sorted(spans)), {"id": script["id"], "matched": sum(map(len, matches.values())),
                    "original": source_count, "reference": reference_count, "review": draft}


def quote_lines(section, locale):
    parts = []
    for line in section["lines"]:
        for row in line[locale].splitlines():
            centered = "<center>" in row
            text = clean(row)
            if text:
                parts.append((text, centered))
    return parts


def text_quotes(collected, messages, locale, font, author, edits, boundaries):
    pages = {(p["character"], p["mode"]): p for p in collected["wiki"]["references"]}
    entries = []
    review = []
    for i, character in enumerate(CHARACTERS):
        versus = pages[character, "versus"]["sections"]
        story = {s["section"]: s for s in pages[character, "story"]["sections"]}
        for block, section in enumerate([*versus, story["Stage 6"], story["Stage 7"]]):
            # Each character has nine versus quotes in opponent order, then
            # two story quotes. Check this ordering against the actual text.
            source = [messages[f"win.quote.{i:02}.{block * 3 + row:02}"] for row in range(3)]
            original = "".join(normalize(text[speaker(text).end():] if speaker(text) else text)
                               for text in source)
            reference = "".join(normalize(clean(line["ja-JP"])) for line in section["lines"])
            similarity = SequenceMatcher(None, original, reference, autojunk=False).ratio()
            if similarity < 0.96:
                review.append({"character": character, "block": block, "similarity": round(similarity, 3),
                               "source": original, "reference": reference})
            first = speaker(source[0])
            prefix = localized_speaker(first, locale) if first else ""
            translated = quote_lines(section, locale)
            lines = [prefix + translated[0][0], *(line for line, _ in translated[1:])]
            slots = [Slot(0, 29, max(1, len(text.strip()))) for text in source if text.strip()]
            parts = layout_lines(lines, slots, font, boundaries)
            if parts == lines:
                indent = font.width(" ")
                for n, (_, centered) in enumerate(translated):
                    if centered:
                        # Center inside the same 464-pixel strip as the original.
                        parts[n] = " " * int((464 - font.width(parts[n])) / (2 * indent)) + parts[n]
                    elif n > 0 and prefix:
                        spaces = min(font.width(prefix), max(0, 464 - font.width(parts[n])))
                        parts[n] = " " * int(spaces / indent) + parts[n]
            for row, text in enumerate(source):
                key = f"win.quote.{i:02}.{block * 3 + row:02}"
                text = edits.pop(key, parts.pop(0) if text.strip() else "")
                author[key] = text
                if font.width(text) > 464:
                    review.append({"id": key, "compressed": text, "cells": 29})
                entries.append(text)
    return entries, review


def write_pack(path, locale, scripts, quotes):
    # FNV-1a source identities, VM cell ranges, and UTF-8 byte strings.
    result = bytearray(struct.pack("<8sBBH", b"T3ST0001", 1 if locale == "zh-CN" else 2, len(scripts), len(quotes)))
    for source_hash, (count, spans) in scripts:
        result.extend(struct.pack("<QHH", source_hash, count, len(spans)))
        for start, cells, text in spans:
            encoded = text.encode("utf-8")
            result.extend(struct.pack("<HHH", start, cells, len(encoded)))
            result.extend(encoded)
    for quote in quotes:
        encoded = quote.encode("utf-8")
        result.extend(struct.pack("<H", len(encoded)))
        result.extend(encoded)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(result)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sources", type=Path, required=True)
    parser.add_argument("--th98port", type=Path, required=True)
    parser.add_argument("--font", type=Path, required=True, help="TrueType/OpenType font with the target locale's CJK glyphs")
    parser.add_argument("--locale", choices=("zh-CN", "zh-TW"), required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--edits", type=Path, help="Optional JSON object with corrected lines keyed by the emitted author IDs")
    args = parser.parse_args()
    collected = load(args.sources)
    sections = {s["script"]: s for page in collected["wiki"]["references"]
                for s in page["sections"] if "script" in s}
    catalogs = args.th98port / "localization"
    schema = load(catalogs / "cutscene-text-ja-JP-schema.json")
    messages = load(catalogs / "cutscene-text-ja-JP.json")["messages"]
    font = FontMetrics(args.font)
    scripts, review = [], []
    author, edits = {}, load(args.edits) if args.edits else {}
    texts = [flatten(zh) for section in sections.values() for _, zh, _ in dialogue_groups(section["lines"], args.locale)]
    prefixes = [name[1 if args.locale == "zh-CN" else 2] + "：" for name in NAMES]
    texts.extend(prefix + "".join(line for line, _ in quote_lines(section, args.locale))
                 for page in collected["wiki"]["references"] for section in page["sections"]
                 if page["mode"] == "versus" or section["section"] in ("Stage 6", "Stage 7")
                 for prefix in ["", *prefixes])
    boundaries = word_boundaries(texts, args.locale)
    for script in schema["scripts"]:
        cells, report = text_script(script, messages, sections[script["id"]]["lines"], args.locale, font, author, edits, boundaries)
        scripts.append((int(script["source_fnv1a64"], 16), cells))
        review.append(report)
    quotes, quote_review = text_quotes(collected, load(catalogs / "game-text-ja-JP.json")["messages"], args.locale, font, author, edits, boundaries)
    if edits:
        raise ValueError(f"Unrecognized author IDs: {', '.join(edits)}")
    write_pack(args.out, args.locale, scripts, quotes)
    args.out.with_suffix(".author.json").write_text(json.dumps(
        author, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    args.out.with_suffix(".review.json").write_text(json.dumps(
        {"source": {"name": collected["wiki"]["name"], "license": collected["wiki"]["license"],
                    "pages": [{k: page[k] for k in ("title", "revision", "url")}
                              for page in collected["wiki"]["references"]]},
         "locale": args.locale,
         "cutscenes": review, "quotes": quote_review}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{args.locale}: {len(scripts)} cutscenes, {len(quotes) // 3} quote blocks; "
          f"{sum(len(r['review']) for r in review)} cutscene and {len(quote_review)} quote review items")


if __name__ == "__main__":
    main()
