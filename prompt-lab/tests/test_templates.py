import templates as t


def test_all_templates_valid():
    all_t = t.load_all()
    assert len(all_t) == 8
    for tid, tpl in all_t.items():
        assert tpl["id"] == tid and tpl["purpose"] and tpl["sections"]
        assert all(s["title"] and s["guidance"] for s in tpl["sections"])


def test_auto_select():
    assert t.auto_select("Daily standup") == "standup"
    assert t.auto_select("CS 161 lecture 4") == "lecture"
    assert t.auto_select("Coffee with Sam") == "general"


def test_render_escapes():
    out = t.render({"name": "A&B", "purpose": "<x>", "sections": [{"title": "S", "guidance": "g"}]})
    assert "A&amp;B" in out and "&lt;x&gt;" in out
