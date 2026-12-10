"""Unified CLI entrypoint: `python -m pipeline <sync|build|vendor|serve|release>`."""

from __future__ import annotations

import sys


def main() -> None:
    if len(sys.argv) < 2 or sys.argv[1] in ("-h", "--help"):
        print(
            "Usage: python -m pipeline <command> [args]\n\n"
            "Commands:\n"
            "  sync     Sync latest Reverse-1999-CN-Asset mappings & missing models\n"
            "  build    Sanitize models, run QA, package Release ZIPs, and build Registry v1\n"
            "  combat   Build official character, Psychube, and monster combat JSON data\n"
            "  vendor   Prepare pre-built browser runtime scripts under docs/vendor/\n"
            "  serve    Run local preview server (docs/ + /models/ canonical mount)\n"
            "  release  Upload release-assets/<tag>/*.zip to GitHub Releases\n"
        )
        return

    cmd = sys.argv[1]
    sys.argv = [f"pipeline {cmd}"] + sys.argv[2:]

    if cmd == "sync":
        from pipeline.sync.upstream import main as run
    elif cmd == "build":
        from pipeline.build_all import main as run
    elif cmd == "combat":
        from pipeline.combat.build_combat_data import main as run
    elif cmd == "vendor":
        from pipeline.vendor import main as run
    elif cmd == "serve":
        from pipeline.server import main as run
    elif cmd == "release":
        from pipeline.release import main as run
    else:
        raise SystemExit(f"Unknown command: {cmd}")
    run()


if __name__ == "__main__":
    main()
