import unittest
from importlib.util import module_from_spec, spec_from_file_location
import sys
from pathlib import Path

spec = spec_from_file_location("story", Path(__file__).with_name("compile-story-text.py"))
story = module_from_spec(spec)
sys.modules[spec.name] = story
spec.loader.exec_module(story)


class Font:
    @staticmethod
    def width(text):
        return len(text) * 16


class StoryLayoutTests(unittest.TestCase):
    def test_old_wiki_cache_does_not_put_ending_markers_in_dialogue(self):
        self.assertEqual(story.clean("要回去了。\njaw\n''ＥＮＤ''\nzhw\n''END''"), "要回去了。")

    def test_cell_matching_counts_a_halfwidth_pair_as_one_cell(self):
        row = story.Row(["AB", "。"], 0, 2, "AB。")
        self.assertEqual(story.slots_for_script([row], {0: [(0, 0), (0, 0)]})[0],
                         [story.Slot(0, 2, 1)])

    def test_keep_explicit_lines_and_final_exclamation(self):
        explicit = ["还有一个对手。", "只剩最后一场！", "一决胜负吧！"]
        self.assertEqual(story.layout_lines(explicit, [story.Slot(0, 10, 10)] * 3, Font(), {}), explicit)

    def test_center_tag_is_preserved_for_quote_layout(self):
        section = {"lines": [{"zh-CN": "最后一场！\n<center>一决胜负吧！</center>"}]}
        self.assertEqual(story.quote_lines(section, "zh-CN"),
                         [("最后一场！", False), ("一决胜负吧！", True)])

    def test_chinese_punctuation_does_not_start_continuation(self):
        slots = [story.Slot(0, 5, 4), story.Slot(0, 5, 5)]
        self.assertEqual(story.layout_lines(["马上开始", "，准备好！"], slots, Font(), {}),
                         ["马上开始，", "准备好！"])

    def test_prefer_breaking_between_words(self):
        slots = [story.Slot(0, 7, 4), story.Slot(0, 7, 5)]
        text = "还有机会一决胜负吧"
        self.assertEqual(story.wrap(text, slots, Font(), {2, 4, 8, 9}), ["还有机会", "一决胜负吧"])

    def test_narrow_slots_do_not_force_a_word_break(self):
        slots = [story.Slot(0, 6, 6), story.Slot(0, 3, 3)]
        text = "还有机会一决胜负吧"
        parts = story.wrap(text, slots, Font(), {2, 4, 8, 9})
        self.assertEqual("".join(parts), text)
        self.assertIn(len(parts[0]), {0, 2, 4, 8, 9})

    def test_cutscene_caption_does_not_share_a_prose_paragraph(self):
        text = "我看看……\n<b>“<center>古代遗迹\n梦幻遗迹</center></b>\n这是什么？"
        self.assertEqual(story.split_centered(text),
                         [(False, "我看看……"), (True, "“古代遗迹\n梦幻遗迹"), (False, "这是什么？")])

    def test_caption_can_leave_an_extra_native_row_empty(self):
        slots = [story.Slot(0, 12, 12), story.Slot(0, 4, 4)]
        self.assertEqual(story.layout_lines(["非统一魔法世界论"], slots, Font(), {}, caption=True),
                         ["非统一魔法世界论", ""])


if __name__ == "__main__":
    unittest.main()
