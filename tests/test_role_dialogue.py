from tools.build_bonus_voices import identify
from tools.build_role_dialogue import build, playable_steps


def line(name, key, **extra):
    return {"names": {"zh": name}, "text": {"zh": "…"}, "audio": key, **extra}


def test_reachable_steps_include_choices_but_not_orphan_frames():
    story = {
        "start": 5, "frames": {
            "5": {"next": 7, "options": [["a", 7], ["b", 2]]},
            "7": {"next": 5},
            "2": {"next": 12},
            "9": {},
        },
    }
    assert [step for step, _ in playable_steps(story)] == [5, 7, 2]


def test_actor_bank_and_play_event_must_agree():
    assert identify("systemvoc_shop3066", "play_systemvoc_shop3066_27") == ("3066", "shop")
    assert identify("systemvoc_shop3066", "play_systemvoc_shop3011_1") is None
    assert identify("hero3158_level_yingmen4_0", "play_level_chap14_hero3158_4") == ("3158", "level")
    assert identify("hero3160_mainstory", "play_hero3160_mainstory_39_1") == ("3160", "story")
    assert identify("activityvoc_story_hero3155_yingmen", "play_activityvoc_story_chap14_hero3155_40") == ("3155", "activity")
    assert identify("hero3160_mainstory", "play_hero3159_mainstory_39_1") is None
    assert identify("hero3160_mainstory", "play_npc_line_3") is None
    assert identify("hero3160_mainstory", "play_hero3160_sfx_2") is None
    assert identify("hero3160_mainstory", "play_hero3160_npc_2") is None
    assert identify("hero3160_mainstory", "play_hero3160_hero3161_2") is None
    assert identify("hero3160_mainstory", "play_hero316001_1") is None


def test_exact_speaker_and_bank_identity_with_deduplicated_locales():
    catalog = [{"nameZh": "红弩箭", "charId": "3004"},
               {"nameZh": "狩勋女巫红弩箭", "charId": "3155"},
               {"nameZh": "爱丝琳", "charId": "3161", "profileOnly": True}]
    events = {
        "1": {"zh": "zh/hero3004/a.ogg"},
        "2": {"en": "en/hero3155/b.ogg"},
        "3": {"zh": "zh/hero3004/a.ogg"},
        "4": {"zh": "zh/hero3005/c.ogg"},
        "5": {"en": "en/hero3004/d.ogg"},
        "6": {"en": "en/hero3161/e.ogg"},
        "7": {"common": "common/effect.ogg"},
        "8": {"en": "en/hero3004/f.ogg"},
        "9": {"en": "en/npc/g.ogg"},
        "10": {"zh": ["zh/hero3004/a.ogg", "zh/hero3004/f.ogg"]},
    }
    frames = {str(i): line("红弩箭", i, next=i+1) for i in range(1, 11)}
    frames["5"] = line("？", 5, next=6)
    frames["6"] = line("爱丝琳", 6, next=7)
    frames["11"] = line("狩勋女巫红弩箭", 9)
    included = set(range(1, 11)) - {8}
    stories = [(101401, {"start": 1, "frames": frames})]
    assert build(catalog, stories, events, included) == {
        "3004": [[101401, 1, 1]], "3155": [[101401, 2, 2]],
    }
