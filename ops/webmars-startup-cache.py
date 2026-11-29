#!/usr/bin/env python3
"""Keep the active release's startup files in the Linux filesystem cache."""

import argparse
import ctypes
import json
import mmap
import os
from pathlib import Path
import re
import signal
import socket
import stat


MEMORY_LIMIT = 64 * 1024 * 1024
MAX_BUILD_MANIFEST_BYTES = 64 * 1024
PAGE_SIZE = mmap.PAGESIZE
RELEASE_ID = re.compile("[0-9a-f]{64}")


def release_file(release, name):
    candidate = release / name
    info = candidate.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        raise ValueError(f"Invalid startup file: {name} (expected a regular file without links)")
    path = candidate.resolve(strict=True)
    if path != candidate or not path.is_relative_to(release):
        raise ValueError(f"Invalid startup file: {name} (symlink or path escape)")
    return path


def release_directory(deploy_root, selector):
    if selector != "current" and not RELEASE_ID.fullmatch(selector):
        raise ValueError(f"Invalid release selector: {selector}")
    releases = (deploy_root / "releases").resolve(strict=True)
    selected = deploy_root / "current" if selector == "current" else releases / selector
    release = selected.resolve(strict=True)
    if release.parent != releases or not RELEASE_ID.fullmatch(release.name) or not release.is_dir():
        raise ValueError(f"Invalid release directory: {release}")
    if selector != "current" and release.name != selector:
        raise ValueError(f"Release directory does not match selector {selector}")
    manifest = release_file(release, "build.json")
    if manifest != release / "build.json":
        raise ValueError("Build manifest must be a regular file, not a symlink")
    with manifest.open("rb") as source:
        contents = source.read(MAX_BUILD_MANIFEST_BYTES + 1)
    if len(contents) > MAX_BUILD_MANIFEST_BYTES:
        raise ValueError(f"Build manifest exceeds the {MAX_BUILD_MANIFEST_BYTES}-byte limit")
    build = json.loads(contents.decode("utf-8"))
    if not isinstance(build, dict) or build.get("id") != release.name:
        raise ValueError(f"Build manifest does not match {release.name}")
    return release


def startup_files(release):
    names = {"index.html", "build.json"}
    assets = release / "assets"
    compressed = list(assets.rglob("*.br"))
    config_sidecar = release / "webmars-config.js.br"
    if config_sidecar.is_file():
        compressed.append(config_sidecar)
    if compressed:
        for sidecar in compressed:
            original = sidecar.relative_to(release).with_suffix("")
            names.update((str(original), f"{original}.br", f"{original}.gz"))
    else:
        # A retained release from before staged startup can still be restored.
        names.update(("webmars-config.js", "assets/css/styles.css"))
        names.update(str(path.relative_to(release)) for path in (assets / "js").rglob("*.js"))
    for name in sorted(names):
        yield release_file(release, name)


def open_startup_file(path):
    """Open a previously selected startup path without following a replacement link."""
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        raise ValueError(f"Invalid startup file: {path} (expected a regular file without links)")
    if path.resolve(strict=True) != path:
        raise ValueError(f"Invalid startup file: {path} (symlink or path escape)")

    flags = os.O_RDONLY | getattr(os, "O_CLOEXEC", 0) | getattr(os, "O_NOFOLLOW", 0)
    descriptor = os.open(path, flags)
    try:
        opened = os.fstat(descriptor)
        if (not stat.S_ISREG(opened.st_mode) or opened.st_nlink != 1
                or opened.st_dev != info.st_dev or opened.st_ino != info.st_ino
                or opened.st_size != info.st_size):
            raise ValueError(f"Invalid startup file: {path} (changed while opening)")
        if path.resolve(strict=True) != path:
            raise ValueError(f"Invalid startup file: {path} (symlink or path escape)")
        return descriptor, opened
    except BaseException:
        os.close(descriptor)
        raise


def pin_files(files):
    opened_files = []
    try:
        # Keep the verified descriptors open through mmap: reopening a path after
        # release_file() would let a swapped symlink redirect the cache outside
        # the selected release.
        for path in files:
            descriptor, info = open_startup_file(path)
            opened_files.append((path, descriptor, info.st_size))

        page_bytes = sum(((size + PAGE_SIZE - 1) // PAGE_SIZE) * PAGE_SIZE
                         for _, _, size in opened_files)
        if page_bytes > MEMORY_LIMIT:
            raise ValueError(f"Startup files occupy {page_bytes} bytes, over the {MEMORY_LIMIT}-byte RAM limit")

        libc = ctypes.CDLL(None, use_errno=True)
        libc.mmap.argtypes = [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_long]
        libc.mmap.restype = ctypes.c_void_p
        libc.mlock.argtypes = [ctypes.c_void_p, ctypes.c_size_t]
        libc.mlock.restype = ctypes.c_int
        map_failed = ctypes.c_void_p(-1).value
        for path, descriptor, size in opened_files:
            if size == 0:
                continue
            # Shared read-only mappings pin the same verified file pages that Nginx serves.
            address = libc.mmap(None, size, mmap.PROT_READ, mmap.MAP_SHARED, descriptor, 0)
            if address == map_failed:
                error = ctypes.get_errno()
                raise OSError(error, os.strerror(error), str(path))
            if libc.mlock(address, size) != 0:
                error = ctypes.get_errno()
                raise OSError(error, os.strerror(error), str(path))
        # The kernel frees the mappings and locks when the process exits.
        return page_bytes
    finally:
        for _, descriptor, _ in opened_files:
            os.close(descriptor)


def notify_ready(status):
    address = os.environ.get("NOTIFY_SOCKET")
    if address:
        if address.startswith("@"):
            address = "\0" + address[1:]
        with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as channel:
            channel.sendto(f"READY=1\nSTATUS={status}".encode(), address)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("deploy_root", type=Path)
    parser.add_argument("selector")
    parser.add_argument("--list", action="store_true", help="Print paths without locking any pages")
    args = parser.parse_args()
    release = release_directory(args.deploy_root, args.selector)
    files = list(startup_files(release))
    if args.list:
        print(*files, sep="\n")
        return
    page_bytes = pin_files(files)
    status = f"{release.name}: {len(files)} files, {page_bytes} bytes locked"
    print(status, flush=True)
    notify_ready(status)
    while True:
        signal.pause()


if __name__ == "__main__":
    main()
