"""Exercise startup-cache release selection without systemd or memory locks."""

import importlib.util
import json
import errno
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch
import unittest


spec = importlib.util.spec_from_file_location("webmars_startup_cache", Path(__file__).with_name("webmars-startup-cache.py"))
cache = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cache)


class ReleaseSelectionTests(unittest.TestCase):
    release_id = "a" * 64

    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()
        self.release = self.root / "releases" / self.release_id
        self.release.mkdir(parents=True)
        self.manifest = self.release / "build.json"

    def write_build(self, path=None, **values):
        if path is None:
            path = self.manifest
        path.write_text(json.dumps({"id": self.release_id, **values}), encoding="utf-8")

    def make_symlink(self, link, target, *, directory=False):
        try:
            link.symlink_to(target, target_is_directory=directory)
        except OSError as error:
            if getattr(error, "winerror", None) == 1314:
                self.skipTest("Creating a symlink requires Windows Developer Mode or elevation")
            raise

    def test_selects_the_exact_release(self):
        self.write_build()
        self.assertEqual(cache.release_directory(self.root, self.release_id), self.release)

    def test_selects_current_symlink(self):
        self.write_build()
        self.make_symlink(self.root / "current", self.release, directory=True)
        self.assertEqual(cache.release_directory(self.root, "current"), self.release)

    def test_explicit_id_does_not_resolve_to_another_release(self):
        self.write_build()
        other_id = "b" * 64
        self.make_symlink(self.release.parent / other_id, self.release, directory=True)
        with self.assertRaisesRegex(ValueError, "does not match selector"):
            cache.release_directory(self.root, other_id)

    def test_rejects_a_nonregular_build_manifest(self):
        self.manifest.mkdir()
        with self.assertRaisesRegex(ValueError, "Invalid startup file: build.json"):
            cache.release_directory(self.root, self.release_id)

    def test_rejects_a_linked_build_manifest(self):
        for location, message in ((self.root, "Invalid startup file"), (self.release, "Invalid startup file")):
            with self.subTest(location=location):
                alternate = location / "other.json"
                self.write_build(alternate)
                self.make_symlink(self.manifest, alternate)
                try:
                    with self.assertRaisesRegex(ValueError, message):
                        cache.release_directory(self.root, self.release_id)
                finally:
                    self.manifest.unlink()

    def test_rejects_a_hard_linked_startup_input(self):
        private = self.root / "private.js"
        startup_asset = self.release / "index.html"
        private.write_text("private startup payload", encoding="utf-8")
        try:
            startup_asset.hardlink_to(private)
        except OSError as error:
            if error.errno in (errno.EACCES, errno.EPERM, errno.ENOTSUP) or getattr(error, "winerror", None) in (1314, 5):
                self.skipTest(f"Creating hard links is unavailable: {error}")
            raise
        with self.assertRaisesRegex(ValueError, "Invalid startup file: index.html"):
            cache.release_file(self.release, "index.html")

    def test_pin_files_rejects_symlink_replaced_after_release_validation(self):
        startup_asset = self.release / "index.html"
        private = self.root / "private.html"
        startup_asset.write_text("public startup payload", encoding="utf-8")
        private.write_text("private data that must not be mapped", encoding="utf-8")
        selected = cache.release_file(self.release, "index.html")
        startup_asset.unlink()
        self.make_symlink(startup_asset, private)

        # Rejection must happen before a platform memory-mapping API is touched.
        with patch.object(cache.ctypes, "CDLL", side_effect=AssertionError("must not map a replaced path")):
            with self.assertRaisesRegex(ValueError, "Invalid startup file:.*regular file without links"):
                cache.pin_files([selected])
        self.assertEqual(private.read_text(encoding="utf-8"), "private data that must not be mapped")

    def test_rejects_a_mismatched_build_manifest(self):
        self.write_build(id="b" * 64)
        with self.assertRaisesRegex(ValueError, "Build manifest does not match"):
            cache.release_directory(self.root, self.release_id)

    def test_rejects_an_oversized_build_manifest_before_parsing(self):
        self.manifest.write_bytes(b" " * (cache.MAX_BUILD_MANIFEST_BYTES + 1))
        with self.assertRaisesRegex(ValueError, "Build manifest exceeds"):
            cache.release_directory(self.root, self.release_id)

    def test_cli_lists_only_files_for_the_selected_release(self):
        self.write_build()
        names = ["assets/css/styles.css", "build.json", "index.html", "webmars-config.js"]
        for name in names:
            path = self.release / name
            path.parent.mkdir(parents=True, exist_ok=True)
            if not path.exists():
                path.touch()
        process = subprocess.run(
            [sys.executable, cache.__file__, str(self.root), self.release_id, "--list"],
            capture_output=True, text=True, check=True, timeout=5,
        )
        self.assertEqual(process.stdout.splitlines(), [str(self.release / name) for name in names])


if __name__ == "__main__":
    unittest.main()
