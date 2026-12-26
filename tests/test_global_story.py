import io
import json
import unittest
from collections import Counter
from zipfile import ZipFile

from tools.global_story import align, apply_lines, paired, raw_rows, transcript


class GlobalSubtitles(unittest.TestCase):
    def test_changed_narration_does_not_shift_subsequent_dialogue(self):
        zh = [('甲', '一'), ('', '旁白'), ('乙', '二')]
        en = [('A', 'One'), ('', 'Location'), ('', 'Narration'), ('B', 'Two')]
        self.assertEqual(list(align(zh, en)), [(zh[0], en[0]), (zh[2], en[3])])
        self.assertEqual(list(align(zh, en[:-1])), [])

    def test_same_line_different_episodes_and_ambiguous_repetition(self):
        units = {
            ('main', '1', '10'): {'zh-CN': ('', [('甲', '啊'), ('甲', '啊')]),
                                  'en': ('', [('A', 'Oh'), ('A', 'Ah')])},
            ('main', '1', '11'): {'zh-CN': ('', [('甲', '啊')]), 'en': ('', [('A', 'Ah')])},
        }
        tables, phrases, scripts = paired(units, {'10': ['101'], '11': ['102']}, {})
        frames = {'2': {'names': {'zh': '甲'}, 'text': {'zh': '啊'}}}
        self.assertFalse(transcript(frames, scripts['101'], phrases, tables)[0])
        self.assertFalse(transcript(frames, set(), phrases, tables)[0])
        lines, _ = transcript(frames, scripts['102'], phrases, tables)
        self.assertEqual(lines['2'], ('11', ('A', 'Ah')))

    def test_global_step_and_voice_must_match(self):
        dlg = [1] + [None] * 10 + [['甲', '', 'A'], None, None, '23', ['台词', '', 'Line']]
        frames = {'1': {'audio': 23, 'names': {'zh': '甲'}, 'text': {'zh': '台词'}}}
        with ZipFile(io.BytesIO(), 'w') as archive:
            archive.writestr('script', json.dumps(['', '', [[1, '', dlg]]]))
            self.assertEqual(raw_rows(archive, 'script', frames), {'1': ('A', 'Line')})
            frames['1']['audio'] = 24
            self.assertFalse(raw_rows(archive, 'script', frames))
            self.assertFalse(raw_rows(archive, 'script', {'2': frames['1']}))

    def test_machine_text_is_dropped_and_native_text_retained(self):
        frames = {
            '1': {'text': {'zh': '一', 'en': 'old'}, 'translated': True, 'audio': 17},
            '2': {'text': {'zh': '二', 'en': 'native'}},
            '3': {'text': {'zh': '三', 'en': 'old'}, 'translated': True},
        }
        audit = {'lines': Counter()}
        detail = apply_lines(frames, {'3': ('', 'Global')}, {}, set(), {}, audit)
        self.assertEqual(detail['missing'], [1])
        self.assertEqual(frames['1'], {'text': {'zh': '一'}, 'audio': 17})
        self.assertEqual(frames['2']['text']['en'], 'native')
        self.assertEqual(frames['3']['text']['en'], 'Global')


if __name__ == '__main__':
    unittest.main()
