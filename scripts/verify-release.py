#!/usr/bin/env python3
"""Check a webMARS release, or verify an upload in private staging."""

import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
import tarfile
import zlib
import unicodedata


CHECKSUMS = "SHA256SUMS"
BUILD = "build.json"
DIGEST = re.compile(r"[0-9a-f]{64}")
CHECKSUM_LINE = re.compile(r"([0-9a-f]{64})  (.+)")
WINDOWS_RESERVED_COMPONENT = re.compile(
    r"(?:con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])",
    re.IGNORECASE,
)
WINDOWS_INVALID_COMPONENT_CHARS = set('<>:"|?*' + chr(92))
MAX_COMPRESSED_ARCHIVE_BYTES = 256 * 1024 * 1024
MAX_EXPANDED_ARCHIVE_BYTES = 1024 * 1024 * 1024
MAX_ARCHIVE_ENTRIES = 32768
MAX_ARCHIVE_FILES = 16384
MAX_ARCHIVE_FILE_BYTES = 128 * 1024 * 1024
MAX_ARCHIVE_TOTAL_FILE_BYTES = 768 * 1024 * 1024
MAX_RELEASE_PATH_CHARACTERS = 4096
MAX_RELEASE_PATH_COMPONENTS = 65  # 64 directory levels plus the filename.
MAX_CHECKSUM_MANIFEST_BYTES = 16 * 1024 * 1024
MAX_BUILD_MANIFEST_BYTES = 64 * 1024


class BoundedReader:
    def __init__(self, source, maximum, label):
        self.source = source
        self.maximum = maximum
        self.label = label
        self.bytes_read = 0

    def read(self, size=-1):
        if size == 0:
            return b""
        remaining = self.maximum - self.bytes_read
        requested = remaining + 1 if size is None or size < 0 else min(size, remaining + 1)
        data = self.source.read(requested)
        self.bytes_read += len(data)
        if self.bytes_read > self.maximum:
            raise ValueError(f"{self.label} exceeds the {self.maximum}-byte limit")
        return data


def path_parts(name):
    if not isinstance(name, str) or len(name) > MAX_RELEASE_PATH_CHARACTERS:
        raise ValueError(f"Invalid release path: path exceeds {MAX_RELEASE_PATH_CHARACTERS} characters")
    parts = name.split("/")
    if len(parts) > MAX_RELEASE_PATH_COMPONENTS:
        raise ValueError(f"Invalid release path: path exceeds {MAX_RELEASE_PATH_COMPONENTS} components")
    if (any(not part or part.startswith(".") for part in parts)
            or any(ch in WINDOWS_INVALID_COMPONENT_CHARS or ord(ch) < 32 or ord(ch) == 127 for ch in name)
            or any(part.endswith((" ", "."))
                   or WINDOWS_RESERVED_COMPONENT.fullmatch(part.split(".", 1)[0].rstrip(" ."))
                   for part in parts)):
        raise ValueError(f"Invalid release path: {name!r}")
    return parts


def portable_path_component_key(component):
    return unicodedata.normalize("NFC", component).casefold()


def register_portable_path(prefixes, name):
    parts = path_parts(name)
    for length in range(1, len(parts) + 1):
        prefix = "/".join(parts[:length])
        key = "/".join(portable_path_component_key(part) for part in parts[:length])
        previous = prefixes.get(key)
        if previous is not None and previous != prefix:
            raise ValueError(f"Release paths collide on case-insensitive or normalization-insensitive filesystems: {previous!r} and {prefix!r}")
        prefixes[key] = prefix


def entry_mode(info, name):
    if getattr(info, "st_file_attributes", 0) & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0):
        raise ValueError(f"Unsupported release entry: {name!r}")
    if stat.S_ISDIR(info.st_mode):
        return "directory"
    if stat.S_ISREG(info.st_mode) and info.st_nlink == 1:
        return "file"
    raise ValueError(f"Unsupported release entry: {name!r}")


def file_digest(path):
    digest = hashlib.sha256()
    before = path.lstat()
    if not stat.S_ISREG(before.st_mode) or before.st_nlink != 1:
        raise ValueError(f"Invalid release file: {path}")
    if before.st_size < 0 or before.st_size > MAX_ARCHIVE_FILE_BYTES:
        raise ValueError(f"Release file exceeds {MAX_ARCHIVE_FILE_BYTES} bytes: {path}")
    flags = (os.O_RDONLY | getattr(os, "O_CLOEXEC", 0)
             | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0))
    with os.fdopen(os.open(path, flags), "rb") as source:
        opened = os.fstat(source.fileno())
        if (not stat.S_ISREG(opened.st_mode) or opened.st_nlink != 1
                or (opened.st_dev, opened.st_ino, opened.st_size)
                != (before.st_dev, before.st_ino, before.st_size)):
            raise ValueError(f"Release file changed while opening: {path}")
        size = 0
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            size += len(chunk)
            if size > MAX_ARCHIVE_FILE_BYTES:
                raise ValueError(f"Release file exceeds {MAX_ARCHIVE_FILE_BYTES} bytes: {path}")
            digest.update(chunk)
        after = os.fstat(source.fileno())
        if (after.st_size, after.st_mtime_ns, after.st_ctime_ns) != (
                opened.st_size, opened.st_mtime_ns, opened.st_ctime_ns):
            raise ValueError(f"Release file changed while reading: {path}")
    return digest.hexdigest()


def read_bounded_file(path, maximum, label):
    before = path.lstat()
    if not stat.S_ISREG(before.st_mode) or before.st_nlink != 1:
        raise ValueError(f"Invalid release file: {label}")
    flags = (os.O_RDONLY | getattr(os, "O_CLOEXEC", 0)
             | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0))
    with os.fdopen(os.open(path, flags), "rb") as source:
        opened = os.fstat(source.fileno())
        if (not stat.S_ISREG(opened.st_mode) or opened.st_nlink != 1
                or (opened.st_dev, opened.st_ino, opened.st_size)
                != (before.st_dev, before.st_ino, before.st_size)):
            raise ValueError(f"Release file changed while opening: {label}")
        chunks = []
        size = 0
        while size <= maximum:
            chunk = source.read(min(1024 * 1024, maximum + 1 - size))
            if not chunk:
                break
            chunks.append(chunk)
            size += len(chunk)
        if size > maximum:
            raise ValueError(f"{label} exceeds the {maximum}-byte limit")
        after = os.fstat(source.fileno())
        if (after.st_size, after.st_mtime_ns, after.st_ctime_ns) != (
                opened.st_size, opened.st_mtime_ns, opened.st_ctime_ns):
            raise ValueError(f"Release file changed while reading: {label}")
        return b"".join(chunks)


def verify(root, expected_id=None, expected_manifest=None):
    if entry_mode(root.lstat(), ".") != "directory":
        raise ValueError("Release root is not a directory")
    files, directories = {}, set()
    pending = [root]
    entry_count = 0
    file_count = 0
    total_file_bytes = 0
    portable_prefixes = {}
    while pending:
        directory = pending.pop()
        with os.scandir(directory) as entries:
            for entry in entries:
                entry_count += 1
                if entry_count > MAX_ARCHIVE_ENTRIES:
                    raise ValueError(f"Release inventory exceeds {MAX_ARCHIVE_ENTRIES} entries")
                path = Path(entry.path)
                name = path.relative_to(root).as_posix()
                path_parts(name)
                register_portable_path(portable_prefixes, name)
                # DirEntry.stat() does not report hard-link counts on Windows.
                info = path.lstat()
                if entry_mode(info, name) == "directory":
                    directories.add(name)
                    pending.append(path)
                else:
                    file_count += 1
                    if file_count > MAX_ARCHIVE_FILES:
                        raise ValueError(f"Release inventory exceeds {MAX_ARCHIVE_FILES} files")
                    if info.st_size < 0 or info.st_size > MAX_ARCHIVE_FILE_BYTES:
                        raise ValueError(f"Release file exceeds {MAX_ARCHIVE_FILE_BYTES} bytes: {name!r}")
                    total_file_bytes += info.st_size
                    if total_file_bytes > MAX_ARCHIVE_TOTAL_FILE_BYTES:
                        raise ValueError(f"Release files exceed {MAX_ARCHIVE_TOTAL_FILE_BYTES} total bytes")
                    files[name] = path
    if CHECKSUMS not in files:
        raise ValueError(f"Missing {CHECKSUMS}")
    manifest = read_bounded_file(files.pop(CHECKSUMS), MAX_CHECKSUM_MANIFEST_BYTES, CHECKSUMS)
    manifest_digest = hashlib.sha256(manifest).hexdigest()
    if expected_manifest is not None and manifest_digest != expected_manifest:
        raise ValueError("Checksum manifest differs from the verified local package")

    expected_files, expected_directories = {}, set()
    checksum_entry_count = 0
    manifest_prefixes = {}
    for line in manifest.decode("utf-8").splitlines():
        checksum_entry_count += 1
        if checksum_entry_count > MAX_ARCHIVE_FILES:
            raise ValueError(f"{CHECKSUMS} exceeds {MAX_ARCHIVE_FILES} file entries")
        match = CHECKSUM_LINE.fullmatch(line)
        if not match:
            raise ValueError(f"Invalid line in {CHECKSUMS}")
        digest, name = match.groups()
        parts = path_parts(name)
        register_portable_path(manifest_prefixes, name)
        if name == CHECKSUMS or name in expected_files:
            raise ValueError(f"Unexpected repeated or self-referential checksum path: {name!r}")
        expected_files[name] = digest
        expected_directories.update("/".join(parts[:length]) for length in range(1, len(parts)))

    for required in (BUILD, "index.html"):
        if required not in expected_files:
            raise ValueError(f"{CHECKSUMS} does not cover {required}")
    extra = (set(files) - expected_files.keys()) | (directories - expected_directories)
    missing = expected_files.keys() - files.keys()
    if extra or missing:
        raise ValueError(f"Release inventory differs from {CHECKSUMS}: "
                         f"unexpected {sorted(extra)[:3]!r}, missing {sorted(missing)[:3]!r}")
    for name, digest in expected_files.items():
        if file_digest(files[name]) != digest:
            raise ValueError(f"Checksum mismatch for {name!r}")

    build = json.loads(read_bounded_file(files[BUILD], MAX_BUILD_MANIFEST_BYTES, BUILD).decode("utf-8"))
    build_id = build.get("id") if isinstance(build, dict) else None
    if not isinstance(build_id, str) or not DIGEST.fullmatch(build_id):
        raise ValueError(f"Invalid ID in {BUILD}")
    if expected_id is not None and build_id != expected_id:
        raise ValueError("Build ID differs from the verified local package")
    return build_id, manifest_digest


def unpack(root, stream):
    # Staging is owned by the deploy process. Materialize only regular files
    # and directories; never apply archive permissions, links or metadata.
    root.mkdir()
    seen = set()
    portable_prefixes = {}
    entry_count = 0
    file_count = 0
    total_file_bytes = 0
    compressed = BoundedReader(stream, MAX_COMPRESSED_ARCHIVE_BYTES, "Compressed release archive")
    with gzip.GzipFile(fileobj=compressed, mode="rb") as decompressed:
        expanded = BoundedReader(decompressed, MAX_EXPANDED_ARCHIVE_BYTES, "Expanded release archive")
        with tarfile.open(fileobj=expanded, mode="r|") as archive:
            for member in archive:
                entry_count += 1
                if entry_count > MAX_ARCHIVE_ENTRIES:
                    raise ValueError(f"Release archive exceeds {MAX_ARCHIVE_ENTRIES} entries")
                name = member.name.removeprefix("./")
                if name == "." and member.isdir():
                    name = ""
                target = root.joinpath(*path_parts(name)) if name else root
                if name:
                    register_portable_path(portable_prefixes, name)
                if name in seen:
                    raise ValueError(f"Duplicate release archive entry: {name!r}")
                seen.add(name)
                if member.isdir():
                    if member.size != 0:
                        raise ValueError(f"Release directory has unexpected data: {name!r}")
                    target.mkdir(parents=True, exist_ok=True)
                elif member.type in (tarfile.REGTYPE, tarfile.AREGTYPE) and name:
                    file_count += 1
                    if file_count > MAX_ARCHIVE_FILES:
                        raise ValueError(f"Release archive exceeds {MAX_ARCHIVE_FILES} files")
                    if member.size < 0 or member.size > MAX_ARCHIVE_FILE_BYTES:
                        raise ValueError(f"Release file exceeds {MAX_ARCHIVE_FILE_BYTES} bytes: {name!r}")
                    total_file_bytes += member.size
                    if total_file_bytes > MAX_ARCHIVE_TOTAL_FILE_BYTES:
                        raise ValueError(f"Release files exceed {MAX_ARCHIVE_TOTAL_FILE_BYTES} total bytes")
                    target.parent.mkdir(parents=True, exist_ok=True)
                    source = archive.extractfile(member)
                    if source is None:
                        raise ValueError(f"Release file has no data stream: {name!r}")
                    with source, target.open("xb") as destination:
                        remaining = member.size
                        while remaining:
                            chunk = source.read(min(1024 * 1024, remaining))
                            if not chunk:
                                raise ValueError(f"Truncated release file: {name!r}")
                            destination.write(chunk)
                            remaining -= len(chunk)
                else:
                    raise ValueError(f"Unsupported release archive entry: {name!r}")
        # Tar's end marker can occur before gzip's trailer. Consume the rest
        # to verify the gzip checksum and detect an interrupted upload.
        while expanded.read(1024 * 1024):
            pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("check", "unpack"))
    parser.add_argument("root", type=Path)
    parser.add_argument("--expect-id")
    parser.add_argument("--expect-manifest")
    args = parser.parse_args()
    try:
        if args.action == "unpack":
            if args.expect_id is None or args.expect_manifest is None:
                parser.error("unpack requires the locally verified build ID and manifest digest")
            unpack(args.root, sys.stdin.buffer)
        identity = verify(args.root, args.expect_id, args.expect_manifest)
        if args.expect_id is None:
            # Bash consumes this protocol on Windows as well as on Linux.
            sys.stdout.buffer.write((" ".join(identity) + "\n").encode("ascii"))
    except (OSError, ValueError, EOFError, tarfile.TarError, zlib.error) as error:
        parser.exit(1, f"[deploy] {error}\n")


if __name__ == "__main__":
    main()
