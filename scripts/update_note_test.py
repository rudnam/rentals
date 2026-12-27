import pathlib
import tempfile
import unittest

from update_note import decision, note_problem


class UpdateNoteTest(unittest.TestCase):
    def test_decision(self):
        app = ["web/src/App.tsx"]
        note = "web/src/updates/2026-12-27-x.json"
        self.assertIsNone(decision(app, "Change it"))
        self.assertIsNone(decision(["internal/rentals/rentals.go"], ""))
        self.assertIsNone(decision(app, "No-update-note:\n\nMore"), "a reason is required")
        self.assertIn(note, decision([*app, note], ""))
        self.assertEqual(decision(app, "Tidy\n\nNo-update-note: only tidies\nX: y"), "no note: only tidies")
        for f in ["README.md", "web/package-lock.json", "go.mod", "internal/server/rentals_test.go", "e2e/tests/a.spec.js", "android/x.kt"]:
            self.assertIn("needed", decision([f], ""), f)

    def test_note_problem(self):
        good = '{"en": "New", "fil": "Bago"}'
        with tempfile.TemporaryDirectory() as tmp:
            for name, text, ok in [
                ("2026-12-27-x", good, True),
                ("2026-13-27-x", good, False),
                ("x", good, False),
                ("2026-12-27-x", '{"en": "New"}', False),
                ("2026-12-27-x", '{"en": "New", "fil": " "}', False),
                ("2026-12-27-x", "{", False),
            ]:
                path = pathlib.Path(tmp, name + ".json")
                path.write_text(text, encoding="utf-8")
                self.assertEqual(note_problem(path) is None, ok, (name, text))


if __name__ == "__main__":
    unittest.main()
