"""Check exact local destinations and HTML structure in the generated site."""

import argparse
from html.parser import HTMLParser
from pathlib import Path
import posixpath
from urllib.parse import unquote, urlsplit


class Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.ids = set()
        self.errors = []
        self.links = []
        self.headings = 0
        self.landmarks = 0
        self.title_elements = 0
        self.language = None

    def handle_starttag(self, tag, attrs):
        info = dict(attrs)
        if tag == "html":
            self.language = info.get("lang")
        if tag == "h1":
            self.headings += 1
        if tag == "main":
            self.landmarks += 1
        if tag == "title":
            self.title_elements += 1
        if "id" in info:
            identifier = info["id"]
            if not identifier or identifier in self.ids:
                self.errors.append(f"missing or duplicate ID {identifier!r}")
            self.ids.add(identifier)
        if tag == "img" and not info.get("alt"):
            self.errors.append("image needs alt text")
        for name in ("href", "src"):
            if name in info:
                self.links.append(info[name])
        if "srcset" in info:
            self.links.extend(candidate.strip().split()[0]
                              for candidate in info["srcset"].split(",") if candidate.strip())


def local_destination(value, page, base):
    if not value:
        raise ValueError("empty URL")
    if any(ord(character) <= 32 for character in value):
        raise ValueError(f"invalid whitespace in URL {value!r}")
    url = urlsplit(value)
    if url.scheme:
        if url.scheme == "https" and url.hostname and not url.username and not url.password:
            return None
        if url.scheme == "mailto" and "@" in url.path and not url.netloc and not url.query:
            return None
        raise ValueError(f"unsupported URL {value!r}")
    path = unquote(url.path)
    if url.netloc or chr(92) in path or url.query:
        raise ValueError(f"invalid local URL {value!r}")
    if path.startswith("/"):
        if page != "404.html" or not path.startswith(base):
            raise ValueError(f"path outside expected page base {value!r}")
        candidate = path.removeprefix(base)
    elif not path:
        candidate = page
    else:
        candidate = posixpath.join(posixpath.dirname(page), path)
    if not candidate or path.endswith("/"):
        candidate = posixpath.join(candidate, "index.html")
    target = posixpath.normpath(candidate)
    if target in {".", ".."} or target.startswith("../"):
        raise ValueError(f"path leaves the output directory {value!r}")
    return target, unquote(url.fragment)


def check_tree(root, base):
    if not root.is_dir():
        return [f"output directory does not exist: {root}"]
    files = {path.relative_to(root).as_posix(): path for path in root.rglob("*") if path.is_file()}
    pages = {}
    errors = [f"missing {name}" for name in ("index.html", "projects/index.html", "contact/index.html", "404.html")
              if name not in files]
    for name, path in sorted(files.items()):
        if path.suffix != ".html":
            continue
        page = Page()
        page.feed(path.read_text(encoding="utf-8"))
        page.close()
        pages[name] = page
        if (page.language, page.headings, page.landmarks, page.title_elements) != ("en", 1, 1, 1):
            page.errors.append("expected lang=en and one H1, main landmark and title")
        errors.extend(f"{name}: {error}" for error in page.errors)

    for name, page in pages.items():
        for value in page.links:
            try:
                destination = local_destination(value, name, base)
                if destination is None:
                    continue
                target, fragment = destination
                if target not in files:
                    raise ValueError(f"missing destination {target!r} ({value!r})")
                if fragment and (target not in pages or fragment not in pages[target].ids):
                    raise ValueError(f"missing fragment {value!r}")
            except ValueError as error:
                errors.append(f"{name}: {error}")
    return errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--base", default="/AndrewMeints/")
    args = parser.parse_args()
    errors = check_tree(args.root, args.base)
    if errors:
        parser.exit(1, "\n".join(errors) + "\n")
    print(f"Checked {sum(1 for _ in args.root.rglob('*.html'))} HTML pages and their linked files.")


if __name__ == "__main__":
    main()
