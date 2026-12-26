"""Build English story subtitles from a pinned Windows Global transcript archive.

Download SOURCE_ZIP into .tmp/global-story-doc.zip, then run
    python tools/global_story.py .tmp/global-story-doc.zip .tmp/quad/web
Input is the existing web-dialogue-05.zip. Only the release ZIP and a local
audit file are produced. No audio, event timing, character data or branches
are taken from the archive. Never promote a previous translation to Global.
"""
import argparse
from collections import Counter, defaultdict
import gzip
import hashlib
import html
import json
from pathlib import Path
import re
import unicodedata
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
REVISION = '4bbf91c96c8c9ffac6dac30d1bc4e0b6e9313d27'
REPO = 'VioletWilde/Reverse1999-Story-Compendium'
SOURCE_ZIP = f'https://codeload.github.com/{REPO}/zip/{REVISION}'
SOURCE_URL = f'https://github.com/{REPO}/tree/{REVISION}'
ARCHIVE_SHA256 = '38bd32de4b583233dadd933a8093b8561bd7c2be24536e928edf072730701b0e'
PREFIX = f'Reverse1999-Story-Compendium-{REVISION}/'
STORY = 'reslib/story/'
SPEAKER = re.compile(r'^(?:<strong>|\*\*)(.+?)[:：](?:</strong>|\*\*)\s*')
CHOICE = re.compile(r'^> \*\*(?:选项|Choice) (\d+)[:：]\*\*\s*')


def plain(s):
    s = re.sub(r'<br\s*/?>', '\n', s, flags=re.I)
    s = re.sub(r'</?[a-zA-Z][^>]*>', '', s)
    return html.unescape(s.replace('**', '').replace(r'\*', '*')).strip()


def norm(s):
    return re.sub(r'\s+', '', unicodedata.normalize('NFKC', plain(s)))


def paragraph(p):
    choice = CHOICE.match(p)
    if choice:
        return '@choice', plain(p[choice.end():])
    m = SPEAKER.match(p)
    if m:
        return plain(m[1]), plain(p[m.end():])
    return '', plain(p)


def episodes(text):
    parts = re.split(r'<a id="episode-([^"]+)"></a>', text)
    for eid, body in zip(parts[1::2], parts[2::2]):
        match = re.search('<!-- reader-body:start -->(.*?)<!-- reader-body:end -->', body, re.S)
        if not match:
            continue
        title = re.search(r'^## [^·]+ · (.+)$', body, re.M)
        paragraphs = re.split(r'\n\s*\n', match[1].strip())
        yield eid, (title[1].strip() if title else '',
                    [paragraph(p) for p in paragraphs if p != '***'])


def archive(source):
    bindings = defaultdict(set)
    for c in json.loads((ROOT/'docs/registry/v1/media/stories.json').read_bytes())['chapters']:
        for e in c['entries']:
            bindings[str(e.get('episode', e['id']))].update(map(str, e.get('storyIds', [])))
    units = defaultdict(dict)
    titles = defaultdict(dict)
    steps = {}
    for name in source.namelist():
        path = name.removeprefix(PREFIX)
        if path.startswith('structured/story_global_'):
            if path.endswith('/episode_bindings.json'):
                for c in json.loads(source.read(name))['chapters']:
                    for e in c['episodes']:
                        bindings[str(e['episode_id'])].update(map(str, e.get('scripts', [])))
            if '/steps/json_story_step_' in path:
                steps[Path(path).stem.split('_')[-1]] = name
        m = re.match(r'readable/story_reader_linked/(en|zh-CN)/([^/]+)/(\d+)-.*\.md$', path)
        if m:
            lang, category, cid = m.groups()
            text = source.read(name).decode('utf-8-sig').replace('\r', '')
            titles[(category, cid)][lang] = text.split('\n', 1)[0].partition(' · ')[2]
            for eid, entry in episodes(text):
                units[(category, cid, eid)][lang] = entry
    if not (steps and units):
        raise ValueError(f'Expected archive {SOURCE_ZIP}')
    return units, bindings, steps, titles


def signature(rows):
    """Require the same pattern of speaker turns and anonymous paragraphs."""
    labels = {'': 0}
    return [labels.setdefault(name, len(labels)) for name, _ in rows]


def key(speaker, text):
    return norm(speaker), norm(text)


def runs(rows):
    """Keep anonymous cards, locations and narration between speaker turns."""
    voiced, gaps = [], [[]]
    for row in rows:
        if row[0]:
            voiced.append(row)
            gaps.append([])
        elif not row[1].startswith('>'):
            gaps[-1].append(row)
    return voiced, gaps


def align(zh, en):
    left, before = runs(zh)
    right, after = runs(en)
    if signature(left) != signature(right):
        # Some characters have alternative names in one language. Only accept
        # a changed alias where the turn boundaries agree and both directions
        # have one consistent partner. Skip all ambiguous speakers.
        if len(left) != len(right) or list(map(len, before)) != list(map(len, after)):
            return
        pairs = set((a[0], b[0]) for a, b in zip(left, right))
        zh_counts, en_counts = Counter(a for a, b in pairs), Counter(b for a, b in pairs)
        for a, b in zip(left, right):
            if zh_counts[a[0]] == en_counts[b[0]] == 1 and (a[0]=='@choice') == (b[0]=='@choice'):
                yield a, b
        return
    yield from zip(left, right)
    for a, b in zip(before, after):
        if len(a) == len(b):
            yield from zip(a, b)


def paired(units, bindings, titles):
    candidates = defaultdict(dict)
    by_phrase = defaultdict(set)
    stats = Counter()
    for (category, cid, eid), entry in units.items():
        if 'en' not in entry or 'zh-CN' not in entry:
            continue
        (zh_title, zh), (en_title, en) = entry['zh-CN'], entry['en']
        titles[(category, cid, eid)] = {'zh-CN': zh_title, 'en': en_title}
        pairs = list(align([r for r in zh if r[0] != '@choice'], [r for r in en if r[0] != '@choice']))
        choices = [[r for r in rows if r[0] == '@choice'] for rows in (zh, en)]
        if len(choices[0]) == len(choices[1]):
            pairs.extend(zip(*choices))
        stats['paired'] += len(pairs)
        stats['unmatched'] += len(zh) - len(pairs)
        for (speaker, text), pair in pairs:
            if not text or not pair[1] or re.search('[一-龥]', pair[1]):
                continue
            k = key(speaker, text)
            by_phrase[k].add(eid)
            table = candidates[eid]
            if k in table and table[k] != pair:
                table[k] = None
            else:
                table[k] = pair
    scripts = defaultdict(set)
    for eid, sids in bindings.items():
        for sid in sids:
            if eid in candidates:
                scripts[sid].add(eid)
    print('Reader alignment', dict(stats), 'bound scripts', len(scripts), flush=True)
    return candidates, by_phrase, scripts


def transcript(frames, known, by_phrase, candidates):
    """Additional scenes missing in the old episode binding table must have
    at least three distinct, globally unique speaker and original text hits.
    Never reuse a phrase from a different episode or join by line number.
    """
    keys = {i: key(f.get('names', {}).get('zh', ''), f['text'].get('zh', ''))
            for i, f in frames.items() if f.get('text')}
    if not known:
        hits = Counter(next(iter(by_phrase[k])) for k in set(keys.values())
                       if len(k[1]) >= 8 and len(by_phrase.get(k, ())) == 1)
        if len(hits) != 1 or max(hits.values()) < 3:
            return {}, set()
        known = hits.keys()
    lookup = {}
    for i, k in keys.items():
        matches = [(eid, candidates[eid][k]) for eid in known if k in candidates[eid]]
        if len(matches) == 1 and matches[0][1]:
            lookup[i] = matches[0]
    return lookup, set(known)


def raw_rows(source, name, frames):
    """Use the Global locale only with matching script, step, text and event."""
    result = {}
    for step, _, dlg, *_ in json.loads(source.read(name))[2]:
        frame = frames.get(str(step))
        voice = dlg[14].split('#', 1)[0] or '0'
        if not (dlg[0] and frame and frame.get('text') and dlg[15][2] and
                voice.isdigit() and int(voice) == frame.get('audio', 0) and
                norm(frame['text'].get('zh', '')) == norm(dlg[15][0]) and
                norm(frame.get('names', {}).get('zh', '')) == norm(dlg[11][0])):
            continue
        result[str(step)] = plain(dlg[11][2]), plain(dlg[15][2])
    return result


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode()


def apply_lines(frames, rows, lines, episodes, candidates, audit):
    counts = Counter()
    missing = []
    for i, f in frames.items():
        for option in f.get('options', []):
            del option[2:]
            options = {candidates[eid].get(key('@choice', option[0])) for eid in episodes}
            options.discard(None)
            if len(options) == 1:
                option.append(options.pop()[1])
                audit['choices'] += 1
        if not f.get('text'):
            continue
        original = not f.pop('translated', False) and f['text'].get('en')
        if i in rows:
            if i in lines:
                audit['cross_checked'] += 1
                if norm(rows[i][1]) != norm(lines[i][1][1]):
                    audit['cross_check_conflicts'] += 1
            name, text = rows[i]
            kind = 'global'
        elif original:
            counts['bundled'] += 1
            continue
        elif i in lines:
            name, text = lines[i][1]
            kind = 'transcript'
        else:
            f['text'].pop('en', None)
            f.get('names', {}).pop('en', None)
            counts['missing'] += 1
            missing.append(int(i))
            continue
        f['text']['en'] = text
        if name:
            f.setdefault('names', {})['en'] = name
        f['english'] = kind
        counts[kind] += 1
    audit['lines'].update(counts)
    return dict(counts=counts, missing=missing, episodes=sorted(episodes))


def write_edition(path, web):
    if hashlib.sha256(path.read_bytes()).hexdigest() != ARCHIVE_SHA256:
        raise ValueError(f'Unexpected transcript archive, expected {SOURCE_ZIP}')
    output = web/'web-dialogue-06.zip'
    audit = dict(source=SOURCE_URL, sha256=ARCHIVE_SHA256, lines=Counter(), scripts={},
                 choices=0, cross_checked=0, cross_check_conflicts=0)
    with ZipFile(path) as archive_zip, ZipFile(web/'web-dialogue-05.zip') as base, \
            ZipFile(output, 'w', ZIP_DEFLATED, compresslevel=3) as out:
        units, bindings, steps, titles = archive(archive_zip)
        candidates, by_phrase, scripts = paired(units, bindings, titles)
        english = json.loads(base.read(STORY+'english.json'))
        translations = defaultdict(set)
        for names in titles.values():
            if names.get('zh-CN') and names.get('en'):
                translations[names['zh-CN']].add(names['en'])
        english['terms'].update({s: next(iter(values)) for s, values in translations.items()
                                 if len(values) == 1})
        for entry in base.infolist():
            name = entry.filename
            if name == STORY+'english.json':
                continue
            raw = base.read(name)
            if name.startswith(STORY+'steps/') and name.endswith('.json.gz'):
                sid = Path(name).name.split('.')[0]
                reel = json.loads(gzip.decompress(raw))
                frames = reel['frames']
                rows = raw_rows(archive_zip, steps[sid], frames) if sid in steps else {}
                lines, episodes_seen = transcript(frames, scripts[sid], by_phrase, candidates)
                audit['scripts'][sid] = apply_lines(frames, rows, lines, episodes_seen, candidates, audit)
                raw = gzip.compress(compact(reel), compresslevel=5, mtime=0)
            out.writestr(entry, raw)
        english['global'] = dict(source=SOURCE_URL, lines=audit['lines'])
        out.writestr(base.getinfo(STORY+'english.json'), compact(english))
    if audit['cross_check_conflicts'] or audit['cross_checked'] < 8500:
        raise ValueError(f"Transcript validation failed: {audit['cross_check_conflicts']} conflicts "
                         f"from {audit['cross_checked']} checks")
    with ZipFile(output) as check:
        if check.testzip():
            raise ValueError('Invalid ZIP')
        audit['release'] = {output.name: dict(entries=len(check.infolist()),
                            bytes=sum(i.file_size for i in check.infolist()),
                            sha256=hashlib.sha256(output.read_bytes()).hexdigest())}
    output.with_suffix('.audit.json').write_bytes(compact(audit))
    print({k: v for k, v in audit.items() if k != 'scripts'})


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('web', type=Path)
    args = parser.parse_args()
    write_edition(args.archive, args.web)
