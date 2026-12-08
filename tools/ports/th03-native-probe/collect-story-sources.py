#!/usr/bin/env python3
"""Collect revision-pinned TH03 story references for local translation review."""

import argparse
import hashlib
import json
import re
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from opencc import OpenCC


WIKI = "https://thwiki.cc"
PREFIX = "游戏对话:东方梦时空/"
CHARACTERS = {
    "reimu": "博丽灵梦",
    "mima": "魅魔",
    "marisa": "雾雨魔理沙",
    "ellen": "爱莲",
    "kotohime": "小兔姬",
    "kana": "卡娜·安娜贝拉尔",
    "rikako": "朝仓理香子",
    "chiyuri": "北白河千百合",
    "yumemi": "冈崎梦美",
}
SECTIONS = {"stage 8": "dm0", "stage 9": "dm1", "end": "ending"}
MARKERS = re.compile(r"^(status|char|narrator|bgm|jaw|zhw|ja|zh|xx)\s*$", re.MULTILINE)
HEADINGS = re.compile(r"^==\s*([^=\n]+?)\s*==[ \t]*$", re.MULTILINE)


def wiki_query(**params):
    query = urlencode({"action": "query", "format": "json", "formatversion": 2, **params})
    request = Request(f"{WIKI}/api.php?{query}", headers={"User-Agent": "EaglerTouhou-TH03-Story-Research/1.0"})
    with urlopen(request, timeout=25) as response:
        return json.load(response)["query"]


def chapter_sections(source, convert):
    headers = list(HEADINGS.finditer(source))
    for index, header in enumerate(headers):
        end = headers[index + 1].start() if index + 1 < len(headers) else len(source)
        body = source[header.end():end]
        markers = list(MARKERS.finditer(body))
        blocks = [
            (marker[1], body[marker.end():markers[pos + 1].start() if pos + 1 < len(markers) else len(body)].strip())
            for pos, marker in enumerate(markers)
        ]
        entries = []
        role, speaker = "narrator", ""
        for pos, (key, content) in enumerate(blocks):
            if key in ("char", "narrator", "status", "bgm"):
                role, speaker = key, content if key == "char" else ""
            elif key == "ja" and role in ("char", "narrator") and pos + 1 < len(blocks) and blocks[pos + 1][0] == "zh":
                zh = blocks[pos + 1][1]
                if content and zh:
                    entries.append({"role": role, "speaker": {"zh-CN": speaker, "zh-TW": convert(speaker)},
                                    "ja-JP": content, "zh-CN": zh, "zh-TW": convert(zh)})
        if entries:
            yield {"section": header[1].strip(), "lines": entries}


def native_catalog(root, locale):
    path = root / "localization" / f"cutscene-text-{locale}.json"
    data = path.read_bytes()
    author = json.loads(data)
    return {"path": path.relative_to(root).as_posix(), "sha256": hashlib.sha256(data).hexdigest(),
            "sourceProfile": author["source_profile"], "runs": len(author["messages"]), "catalog": author}


def collect(th98port, revisions):
    convert = OpenCC("s2t").convert
    titles = {f"{PREFIX}{name}{mode}/中日对照": (character, mode != "")
              for character, name in CHARACTERS.items() for mode in ("", "/对战")}
    params = {"prop": "revisions", "rvprop": "ids|content", "rvslots": "main"}
    if revisions:
        params["revids"] = "|".join(str(revisions[title]) for title in titles)
    else:
        params["titles"] = "|".join(titles)
    pages = {page["title"]: page for page in wiki_query(**params)["pages"]}
    assert set(pages) == set(titles), "THBWiki returned a different title set"

    references = []
    covered = set()
    for title, (character, versus) in titles.items():
        page = pages[title]
        revision = page["revisions"][0]
        sections = list(chapter_sections(revision["slots"]["main"]["content"], convert))
        assert sections, f"{title}: no paired dialogue"
        for section in sections:
            key = section["section"].lower()
            if not versus and key in SECTIONS:
                section["script"] = f"{SECTIONS[key]}.{character}"
                covered.add(section["script"])
            elif not versus and key == "after staff":
                section["script"] = "extra-ending"
                covered.add(section["script"])
        references.append({"title": title, "character": character, "mode": "versus" if versus else "story",
                           "revision": revision["revid"], "url": f"{WIKI}/index.php?oldid={revision['revid']}",
                           "sections": sections})
    formats = {locale: native_catalog(th98port, locale) for locale in ("ja-JP", "en-US")}
    script_schema = json.loads((th98port / "localization/cutscene-text-ja-JP-schema.json").read_text(encoding="utf-8"))
    script_ids = {script["id"] for script in script_schema["scripts"]}
    license_url = wiki_query(meta="siteinfo", siprop="rightsinfo")["rightsinfo"]["url"]
    return {"schema": "eagler-touhou/th03-story-sources/1", "localeIds": ["zh-CN", "ja-JP", "en-US", "zh-TW"],
            "wiki": {"name": "THBWiki", "license": license_url, "traditionalConversion": "OpenCC s2t (unreviewed)",
                     "references": references},
            "native": formats, "scriptsWithWikiSections": sorted(covered & script_ids),
            "scriptsWithoutWikiSections": sorted(script_ids - covered)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--th98port", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True, help="Local UTF-8 reference output, not a game pack")
    parser.add_argument("--revisions", type=Path, default=Path(__file__).with_name("story-wiki-revisions.json"),
                        help="JSON mapping of THBWiki titles to revision IDs")
    args = parser.parse_args()
    revisions = json.loads(args.revisions.read_text(encoding="utf-8"))
    result = collect(args.th98port, revisions)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"THBWiki: {len(result['wiki']['references'])} pages; "
          f"{len(result['scriptsWithWikiSections'])} script sections mapped; "
          f"unmapped: {', '.join(result['scriptsWithoutWikiSections']) or 'none'}")


if __name__ == "__main__":
    main()
