"""Generate the static portfolio with Python's standard library."""

import argparse
from html import escape
import json
from pathlib import Path, PurePosixPath
import posixpath
import re
from shutil import copyfile, rmtree
from string import Template
from tempfile import mkdtemp
from urllib.parse import urlsplit

from check import check_tree


ROOT = Path(__file__).resolve().parents[1]
SLUG = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
ASSET = re.compile(r"assets/(?:[a-z0-9][a-z0-9._-]*/)*[a-z0-9][a-z0-9._-]*")
BASE = re.compile(r"/(?:[A-Za-z0-9][A-Za-z0-9-]*/)*")
RESUME = "assets/andrew-meints-resume.pdf"
PUBLIC_SITE = "https://andmeints.github.io/AndrewMeints/"
FAVICON = "assets/favicon.svg"
ANALYTICS_JS = "assets/js/web-analytics.js"
ANALYTICS_CSS = "assets/css/web-analytics.css"
SOCIAL_WIDTH, SOCIAL_HEIGHT = 1200, 630
MEDIA_TYPES = {".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png"}
SITE_CSS = "assets/css/site.css"
MOTION_CSS = "assets/css/motion.css"
CAD_CSS = "assets/css/cad-viewer.css"
CAD_JS = "assets/js/cad-viewer.js"
SITE_JS = "assets/js/site.js"
YOUTUBE_ID = re.compile(r"[A-Za-z0-9_-]{11}")
CAD_TYPES = {".glb", ".stl", ".step", ".stp", ".3mf"}
GENERATOR_MARKER = "andrew-meints-portfolio-v1"


def json_object(items):
    result = {}
    for key, value in items:
        if key in result:
            raise ValueError(f"duplicate JSON key: {key}")
        result[key] = value
    return result


def read_json(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=json_object)
    except ValueError as error:
        raise ValueError(f"{path.name}: {error}") from error


def nonempty_text(value, label):
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{label} needs nonempty text")
    return value


def array(value, label):
    if not isinstance(value, list):
        raise ValueError(f"{label} must be an array")
    return value


def texts(value, label):
    return [nonempty_text(item, label) for item in array(value, label)]


def asset_path(path, prefix, suffixes):
    if not isinstance(path, str) or not ASSET.fullmatch(path):
        raise ValueError(f"unsafe asset path: {path!r}")
    if not path.startswith(prefix) or PurePosixPath(path).suffix not in suffixes:
        raise ValueError(f"unexpected asset type or directory: {path!r}")
    return path


def dimension(value):
    if type(value) is not int or not 0 < value <= 15000:
        raise ValueError("image dimensions must be positive pixel values up to 15000")
    return value


def validate_figure(figure, prefix, assets):
    if not isinstance(figure, dict):
        raise ValueError("expected a figure object")
    primary = asset_path(figure["path"], prefix, MEDIA_TYPES)
    if primary.endswith(".webp"):
        raise ValueError("use a JPEG or PNG as the figure fallback")
    assets.add(primary)
    width = dimension(figure["width"])
    dimension(figure["height"])
    nonempty_text(figure["alt"], "figure alt text")
    if "caption" in figure:
        nonempty_text(figure["caption"], "figure caption")
    seen = set()
    for variant in array(figure.get("variants", []), "image variants"):
        path = asset_path(variant["path"], prefix, MEDIA_TYPES)
        variant_width = dimension(variant["width"])
        kind = MEDIA_TYPES[PurePosixPath(path).suffix]
        key = kind, variant_width
        if variant_width > width or key in seen or path == primary or (kind != "image/webp" and variant_width == width):
            raise ValueError(f"duplicate or oversized image variant {path}")
        seen.add(key)
        assets.add(path)


def validate_url(value):
    if not isinstance(value, str) or any(ord(character) <= 32 for character in value):
        raise ValueError("invalid HTTPS link")
    url = urlsplit(value)
    if url.scheme != "https" or not url.hostname or url.username is not None or url.password is not None:
        raise ValueError(f"expected an HTTPS link: {value!r}")
    return value


def validate_content():
    profile = read_json(ROOT / "content/profile.json")
    for key in ("name", "education", "introduction"):
        nonempty_text(profile[key], key)
    for position in array(profile["experience"], "experience"):
        for key in ("organization", "role", "period", "summary"):
            nonempty_text(position[key], f"experience {key}")
    if not re.fullmatch(r"[A-Za-z0-9._+%-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", profile["email"]):
        raise ValueError("invalid contact email")
    validate_url(profile["linkedin"])
    if profile["resume"] != RESUME:
        raise ValueError(f"résumé must use {RESUME}")
    order = texts(profile["project_order"], "project order")
    if not order or len(order) != len(set(order)) or any(not SLUG.fullmatch(slug) for slug in order):
        raise ValueError("project order needs unique lowercase hyphenated slugs")
    discovered = {path.stem for path in (ROOT / "content/projects").glob("*.json")}
    if discovered != set(order):
        raise ValueError(f"project files and order disagree: {sorted(discovered ^ set(order))}")
    assets = {RESUME}
    projects = {}
    for slug in order:
        project = read_json(ROOT / "content/projects" / f"{slug}.json")
        if project["slug"] != slug:
            raise ValueError(f"project slug must match filename: {slug}")
        for key in ("title", "takeaway", "role", "context"):
            nonempty_text(project[key], f"{slug} {key}")
        if "date" in project:
            nonempty_text(project["date"], f"{slug} date")
        texts(project["tools"], f"{slug} tools")
        sections = array(project["sections"], f"{slug} sections")
        if not sections:
            raise ValueError(f"{slug} needs a case study")
        section_ids = set()
        for section in sections:
            section_id = nonempty_text(section["id"], f"{slug} section ID")
            if not SLUG.fullmatch(section_id) or section_id in section_ids:
                raise ValueError(f"{slug} needs unique lowercase hyphenated section IDs")
            section_ids.add(section_id)
            nonempty_text(section["heading"], f"{slug} heading")
            paragraphs = texts(section.get("paragraphs", []), f"{slug} paragraphs")
            steps = texts(section.get("steps", []), f"{slug} steps")
            if not paragraphs and not steps:
                raise ValueError(f"{slug} has an empty case study section")
        figures = array(project["figures"], f"{slug} figures")
        for figure in figures:
            validate_figure(figure, f"assets/images/{slug}/", assets)
            target_section = nonempty_text(figure.get("section"), f"{slug} figure section")
            if target_section not in section_ids:
                raise ValueError(f"{slug} figure refers to unknown section: {target_section!r}")
        if "cover" in project:
            validate_figure(project["cover"], f"assets/images/{slug}/", assets)
        if "hero" in project:
            hero = project["hero"]
            hero_path = nonempty_text(hero["path"], f"{slug} opening figure path")
            if sum(figure["path"] == hero_path for figure in figures) != 1:
                raise ValueError(f"{slug} opening figure must reference exactly one case figure")
            if type(hero.get("repeat_in_section", False)) is not bool:
                raise ValueError(f"{slug} opening figure repeat_in_section must be a boolean")
        for related in texts(project.get("related", []), f"{slug} related projects"):
            if related not in order or related == slug:
                raise ValueError(f"{slug} has an invalid related project: {related!r}")
        for link in array(project.get("links", []), f"{slug} external links"):
            nonempty_text(link["label"], "link label")
            validate_url(link["url"])
        for video in array(project.get("videos", []), f"{slug} videos"):
            nonempty_text(video["title"], "video title")
            if "credit" in video:
                nonempty_text(video["credit"], "video credit")
            if not YOUTUBE_ID.fullmatch(nonempty_text(video["youtube_id"], "YouTube video ID")):
                raise ValueError(f"{slug} contains an invalid YouTube video ID")
        for model in array(project.get("cad_files", []), f"{slug} CAD files"):
            nonempty_text(model["label"], "CAD file label")
            assets.add(asset_path(model["path"], f"assets/cad/{slug}/", CAD_TYPES))
            if "units" in model:
                nonempty_text(model["units"], "CAD units")
        if "cad_section_after" in project:
            target_section = nonempty_text(project["cad_section_after"], "CAD section placement")
            if target_section not in section_ids:
                raise ValueError(f"{slug} CAD section refers to unknown section: {target_section!r}")
        if "evidence_table" in project:
            table = project["evidence_table"]
            nonempty_text(table["heading"], "evidence heading")
            if "section" in table:
                target_section = nonempty_text(table["section"], "evidence table section")
                if target_section not in section_ids:
                    raise ValueError(f"{slug} evidence table refers to unknown section: {target_section!r}")
            if len(texts(table["headers"], "evidence headers")) != 2:
                raise ValueError("evidence table needs two column headers")
            for row in array(table["rows"], "evidence rows"):
                if len(texts(row, "evidence row")) != 2:
                    raise ValueError("each evidence row needs two values")
        projects[slug] = project
    for skill in array(profile["skills"], "skills"):
        nonempty_text(skill["title"], "skill title")
        nonempty_text(skill["details"], "skill details")
        for slug in skill_projects(skill):
            if slug not in projects:
                raise ValueError(f"unknown project for skill: {slug!r}")
    for credential in array(profile["certifications"], "certifications"):
        nonempty_text(credential["title"], "certification title")
        nonempty_text(credential["details"], "certification details")
    if "portrait" in profile:
        validate_figure(profile["portrait"], "assets/images/profile/", assets)
    assets.update(social_image_path(figure) for figure in social_figures(profile, projects))
    return profile, projects, assets


def render(template, **fields):
    source = (ROOT / "templates" / f"{template}.html").read_text(encoding="utf-8")
    return Template(source).substitute(fields)


def relative(directory, target):
    if not target or target.startswith("#"):
        if directory:
            return posixpath.relpath(".", directory) + "/" + target
        return target or "./"
    path = posixpath.relpath(target, directory or ".")
    return path + "/" if target.endswith("/") else path


def project_route(slug):
    return f"projects/{slug}/"


def anchor(url, text):
    return f'<a href="{escape(url)}">{escape(text)}</a>'


def page_links(profile, href):
    return {
        "name": escape(profile["name"]),
        "home": escape(href("")),
        "skills": escape(href("#skills")),
        "projects": escape(href("projects/")),
        "contact": escape(href("contact/")),
        "resume": escape(href(profile["resume"])),
        "linkedin": escape(profile["linkedin"]),
    }


def image(figure, href, sizes, immediate):
    primary = figure["path"]
    width = figure["width"]
    height = figure["height"]
    sets = {}
    for variant in figure.get("variants", []):
        mime = MEDIA_TYPES[PurePosixPath(variant["path"]).suffix]
        sets.setdefault(mime, []).append((variant["width"], variant["path"]))

    def candidates(entries):
        return ", ".join(f"{escape(href(path))} {pixels}w" for pixels, path in sorted(entries))

    fallback_mime = MEDIA_TYPES[PurePosixPath(primary).suffix]
    fallback = sets.pop(fallback_mime, [])
    srcset = f' srcset="{candidates(fallback + [(width, primary)])}" sizes="{sizes}"' if fallback else ""
    loading = 'fetchpriority="high"' if immediate else 'loading="lazy" decoding="async"'
    img = (f'<img src="{escape(href(primary))}" alt="{escape(figure["alt"])}" '
           f'width="{width}" height="{height}" {loading}{srcset}>')
    sources = "".join(f'<source type="{mime}" srcset="{candidates(entries)}" sizes="{sizes}">'
                      for mime, entries in sorted(sets.items()))
    return f"<picture>{sources}{img}</picture>" if sources else img


def full_figure(figure, href, *, immediate=False, css="", direct=False, sizes="(min-width: 1280px) 1200px, 92vw"):
    if not figure:
        return ""
    caption = figure.get("caption")
    caption_html = f"<figcaption>{escape(caption)}</figcaption>" if caption else ""
    markup = image(figure, href, sizes, immediate)
    if direct:
        label = f'Open full-size image: {escape(figure["alt"])}'
        markup = (f'<a href="{escape(href(figure["path"]))}" aria-label="{label}">'
                  f'{markup}<span class="figure-open">Open full-size image</span></a>')
    ratio = figure["width"] / figure["height"]
    return (f'<figure class="figure {css}" style="--measure: {figure["width"]}px; '
            f'--image-ratio: {ratio:.8f}">{markup}{caption_html}</figure>')


def project_cover(project):
    return project.get("cover") or next(iter(project["figures"]), None)


def project_hero(project):
    path = project.get("hero", {}).get("path")
    return next((figure for figure in project["figures"] if figure["path"] == path), None)


def social_figure(project):
    return project_hero(project) or project_cover(project)


def social_figures(profile, projects):
    candidates = [profile.get("portrait"), *(social_figure(project) for project in projects.values())]
    return {figure["path"]: figure for figure in candidates if figure}.values()


def social_image_path(figure):
    path = PurePosixPath(figure["path"])
    return path.with_name(path.stem + "-social.jpg").as_posix()


def social_metadata(route, title, description, figure):
    values = {
        "type": "website",
        "title": title,
        "description": description,
        "url": PUBLIC_SITE + route,
        "image": PUBLIC_SITE + social_image_path(figure),
        "image:type": "image/jpeg",
        "image:width": str(SOCIAL_WIDTH),
        "image:height": str(SOCIAL_HEIGHT),
        "image:alt": figure["alt"],
    }
    return "\n  ".join(f'<meta property="og:{key}" content="{escape(value)}">'
                       for key, value in values.items())


def skill_projects(skill):
    primary = [skill["project"]] if "project" in skill else []
    return primary + texts(skill.get("additional_projects", []), "additional skill projects")


def project_entry(project, href, entry_class, heading_tag):
    cover = project_cover(project)
    sizes = "(min-width: 1280px) 590px, (min-width: 640px) 45vw, 92vw"
    if entry_class in {"feature", "feature-secondary"}:
        sizes = "(min-width: 1280px) 690px, (min-width: 768px) 54vw, 92vw"
    elif entry_class == "entry-compact":
        sizes = "(min-width: 960px) 30vw, (min-width: 640px) 45vw, 92vw"
    cover_html = ""
    if cover:
        cover_image = image(cover, href, sizes, False)
        caption = cover.get("caption")
        caption_html = f"<figcaption>{escape(caption)}</figcaption>" if caption else ""
        cover_html = f'<figure class="cover">{cover_image}{caption_html}</figure>'
    return render("project-entry", image=cover_html, entry_class=entry_class,
                  heading_tag=heading_tag, href=escape(href(project_route(project["slug"]))),
                  title=escape(project["title"]), takeaway=escape(project["takeaway"]),
                  role=escape(project["role"]))


def home_contents(profile, projects, href, links):
    portrait = profile.get("portrait")
    hero_sizes = "(min-width: 1280px) 405px, (min-width: 768px) 35vw, 86vw"
    intro_figure = (full_figure(portrait, href, immediate=True, css="portrait", sizes=hero_sizes)
                    if portrait else '<div class="portrait portrait-placeholder" aria-hidden="true"></div>')
    experience = []
    for position in profile["experience"]:
        experience.append(
            f'<article><h3>{escape(position["organization"])}</h3>'
            f'<p class="experience-role">{escape(position["role"])}</p>'
            f'<p class="experience-period">{escape(position["period"])}</p>'
            f'<p>{escape(position["summary"])}</p></article>'
        )
    skills = []
    for skill in profile["skills"]:
        evidence = "".join(anchor(href(project_route(slug)), projects[slug]["title"])
                           for slug in skill_projects(skill))
        if evidence:
            evidence = f'<div class="skill-projects">{evidence}</div>'
        skills.append(f'<div><h3>{escape(skill["title"])}</h3><p>{escape(skill["details"])}</p>{evidence}</div>')
    featured_styles = ("feature", "feature-card", "feature-card", "feature-card", "feature-secondary")
    featured_entries = (project_entry(project, href, style, "h3")
                        for project, style in zip(projects.values(), featured_styles))
    credentials = "".join(f'<div><h3>{escape(credential["title"])}</h3>'
                          f'<p>{escape(credential["details"])}</p></div>'
                          for credential in profile["certifications"])
    return render("home", **links, education=escape(profile["education"]),
                  introduction=escape(profile["introduction"]), experience_entries="".join(experience),
                  skill_entries="".join(skills), certification_entries=credentials, intro_figure=intro_figure,
                  featured_entries="".join(featured_entries))


def case_cad(project, href):
    previews = []
    for model in project.get("cad_files", []):
        suffix = PurePosixPath(model["path"]).suffix.lower()
        if suffix == ".stl":
            label = escape(model["label"])
            path = escape(href(model["path"]))
            units = escape(model.get("units", "Units not encoded in STL"))
            previews.append(f'<option value="{path}" data-units="{units}">{label}</option>')
    if not previews:
        return ""
    return render("cad-viewer", options="".join(previews))


def case_contents(project, projects, href, links):
    hero_settings = project.get("hero", {})
    hero = project_hero(project)
    opening_figure = full_figure(hero, href, immediate=True, direct=True, css="project-hero",
                                 sizes="(min-width: 1320px) 1220px, 92vw")

    figures_by_section = {section["id"]: [] for section in project["sections"]}
    for figure in project["figures"]:
        if figure is not hero or hero_settings.get("repeat_in_section", False):
            figures_by_section[figure["section"]].append(figure)

    evidence = ""
    section_table = ""
    table = project.get("evidence_table")
    if table and table["rows"]:
        headers = "".join(f'<th scope="col">{escape(header)}</th>' for header in table["headers"])
        rows = "".join(f'<tr><th scope="row">{escape(left)}</th><td>{escape(right)}</td></tr>'
                       for left, right in table["rows"])
        table_body = f'<thead><tr>{headers}</tr></thead><tbody>{rows}</tbody></table>'
        if "section" in table:
            section_table = (f'<table class="evidence-table"><caption>{escape(table["heading"])}</caption>'
                             f'{table_body}')
        else:
            evidence = (f'<section class="case-section"><h2 id="evidence-heading">{escape(table["heading"])}</h2>'
                        f'<table class="evidence-table" aria-labelledby="evidence-heading">{table_body}</section>')

    sections = []
    cad_section = case_cad(project, href)
    first_image = hero is None
    for section in project["sections"]:
        paragraphs = "".join(f"<p>{escape(paragraph)}</p>" for paragraph in section.get("paragraphs", []))
        steps = "".join(f"<li>{escape(step)}</li>" for step in section.get("steps", []))
        if steps:
            paragraphs += f"<ol>{steps}</ol>"
        if section_table and table["section"] == section["id"]:
            paragraphs += section_table
        images = []
        for figure in figures_by_section[section["id"]]:
            images.append(full_figure(figure, href, immediate=first_image, direct=True,
                                      sizes="(min-width: 1280px) 590px, (min-width: 900px) 48vw, 86vw"))
            first_image = False
        layout_class = "case-layout case-layout-with-figures" if images else "case-layout"
        figures = f'<div class="supporting-figures">{"".join(images)}</div>' if images else ""
        sections.append(f'<section class="case-section" id="case-{escape(section["id"])}">'
                        f'<h2>{escape(section["heading"])}</h2><div class="{layout_class}">'
                        f'<div class="case-copy">{paragraphs}</div>{figures}</div></section>')
        if project.get("cad_section_after") == section["id"]:
            sections.append(cad_section)
            cad_section = ""

    videos = []
    for video in project.get("videos", []):
        title = escape(video["title"])
        video_id = video["youtube_id"]
        credit = f'<p class="video-credit">{escape(video["credit"])}</p>' if "credit" in video else ""
        videos.append(f'<div class="video-card"><h3>{title}</h3>{credit}'
                      f'<iframe class="video-frame" src="https://www.youtube-nocookie.com/embed/{video_id}" '
                      f'title="{title}" width="560" height="315" loading="lazy" '
                      'referrerpolicy="strict-origin-when-cross-origin" '
                      'allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>'
                      f'<div class="video-actions"><a href="https://youtu.be/{video_id}">Watch on YouTube</a></div>'
                      '</div>')
    video_section = ""
    if videos:
        video_section = f'<section class="case-section"><h2>Project video</h2>{"".join(videos)}</section>'

    metadata = {
        "Role": project["role"],
        "Team context": project["context"],
        "Tools": ", ".join(project["tools"]),
        "Date": project.get("date"),
    }
    details = "".join(f"<div><dt>{label}</dt><dd>{escape(value)}</dd></div>"
                      for label, value in metadata.items() if value)
    related = [anchor(href(project_route(slug)), projects[slug]["title"]) for slug in project.get("related", [])]
    related += [anchor(link["url"], link["label"]) for link in project.get("links", [])]
    related_html = ""
    if related:
        items = "".join(f"<li>{link}</li>" for link in related)
        related_html = f'<section class="case-section"><h2>Related work</h2><ul>{items}</ul></section>'
    return render("case", **links, title=escape(project["title"]), takeaway=escape(project["takeaway"]),
                  metadata=details, opening_figure=opening_figure, sections="".join(sections),
                  videos=video_section, cad=cad_section,
                  related=related_html, evidence=evidence)


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(value, encoding="utf-8", newline="\n")


def copy_assets(staging, sources, assets):
    for relative_path in sorted(assets):
        for directory in sources:
            source = directory / relative_path
            if not source.is_file():
                continue
            if not source.resolve().is_relative_to(directory.resolve()):
                raise ValueError(f"asset points outside its source directory: {relative_path}")
            if any(part.name not in {entry.name for entry in part.parent.iterdir()}
                   for part in [source, *source.parents] if part != directory and directory in part.parents):
                raise ValueError(f"asset path case mismatch: {relative_path}")
            destination = staging / relative_path
            destination.parent.mkdir(parents=True, exist_ok=True)
            copyfile(source, destination)
            break
        else:
            raise ValueError(f"missing required asset: {relative_path}")


def generate(staging, preview, base):
    profile, projects, assets = validate_content()
    static = ROOT / "static"
    sources = [static]
    if preview:
        sources.insert(0, ROOT.parent / "ReviewAssets")
    copy_assets(staging, [static], {SITE_CSS, MOTION_CSS, SITE_JS, CAD_CSS, CAD_JS, FAVICON,
                                   ANALYTICS_JS, ANALYTICS_CSS})
    copy_assets(staging, sources, assets)
    css = (staging / SITE_CSS).read_text(encoding="utf-8")
    public_routes = ["", "contact/", "projects/", *(project_route(slug) for slug in projects)]

    def analytics_head(href, route=None):
        canonical = PUBLIC_SITE + route if not preview and route in public_routes else ""
        allowed = " ".join(PUBLIC_SITE + path for path in public_routes) if canonical else ""
        return (
            '<meta name="referrer" content="strict-origin-when-cross-origin">\n'
            f'  <link rel="stylesheet" href="{escape(href(ANALYTICS_CSS))}">\n'
            f'  <script src="{escape(href(ANALYTICS_JS))}" defer '
            f'data-analytics-url="{escape(canonical)}" data-analytics-referrers="{escape(allowed)}"></script>'
        )

    def make_page(directory, title, description, kind, contents, social_image,
                  cad_enabled=False, share_description=None):
        def href(target):
            return relative(directory, target)

        links = page_links(profile, href)
        route = directory.rstrip("/") + "/" if directory else ""
        page = render("layout", title=escape(title), description=escape(description),
                      favicon=escape(href(FAVICON)),
                      analytics=analytics_head(href, route),
                      social=social_metadata(route, title, share_description or description, social_image),
                      stylesheet=escape(href(SITE_CSS)), motion_stylesheet=escape(href(MOTION_CSS)),
                      script=escape(href(SITE_JS)),
                      cad_head=(f'<link rel="stylesheet" href="{escape(href(CAD_CSS))}">'
                                f'<script src="{escape(href(CAD_JS))}" defer></script>' if cad_enabled else ""),
                      robots="noindex, nofollow" if preview else "index, follow",
                      main_class=kind, header=render("header", **links), footer=render("footer", **links),
                      content=contents(href, links))
        write(staging / directory / "index.html", page)

    name = profile["name"]
    default_social = social_figure(next(iter(projects.values())))
    home_social = profile.get("portrait") or default_social
    make_page("", f"{name} | Engineering Portfolio", profile["introduction"], "home",
              lambda href, links: home_contents(profile, projects, href, links), home_social,
              share_description=f"{name} is a mechanical engineering student interested in product design. "
                                "Explore his projects and engineering experience.")
    make_page("projects", f"Projects | {name}", f"Explore {name}’s engineering projects in product design, "
              "manufacturing, electronics and programming.", "projects-page",
              lambda href, _: render("projects", entries="".join(
                  project_entry(project, href, "entry-compact", "h2") for project in projects.values())),
              default_social)
    make_page("contact", f"Contact Me | {name}", f"Contact {name} about mechanical engineering and projects.",
              "contact-page",
              lambda _, links: render("contact", **links, email=escape(profile["email"]),
                                      mailto=escape("mailto:" + profile["email"])), home_social)
    for slug, project in projects.items():
        make_page(project_route(slug), f'{project["title"]} | {name}', project["takeaway"], "project-page",
                  lambda href, links: case_contents(project, projects, href, links),
                  social_figure(project) or default_social,
                  cad_enabled=any(model["path"].endswith(".stl") for model in project.get("cad_files", [])))
    error_links = page_links(profile, lambda target: base + target)
    error_title = f"Page unavailable | {name}"
    error_description = f"Find your way back to {name}’s engineering portfolio."
    write(staging / "404.html", render("error", **error_links, css=css, title=escape(error_title),
                                      description=escape(error_description), favicon=escape(base + FAVICON),
                                      analytics=analytics_head(lambda asset: base + asset),
                                      social=social_metadata("404.html", error_title, error_description, home_social),
                                      header=render("header", **error_links), footer=render("footer", **error_links)))
    write(staging / ".nojekyll", GENERATOR_MARKER + "\n")
    errors = check_tree(staging, base)
    if errors:
        raise ValueError("\n".join(errors))


def build(preview, base):
    destination = ROOT / (".preview/AndrewMeints" if preview else "docs")
    destination.parent.mkdir(parents=True, exist_ok=True)
    lock = destination.with_name(f".{destination.name}-build")
    lock.mkdir()
    try:
        staging = Path(mkdtemp(prefix="staging-", dir=lock))
        previous = lock / "previous-output"
        generate(staging, preview, base)
        if destination.exists():
            marker = destination / ".nojekyll"
            if (destination.is_symlink() or not marker.is_file() or marker.is_symlink()
                    or marker.read_text(encoding="utf-8").strip() != GENERATOR_MARKER):
                raise ValueError(f"refusing to replace an unrecognized output: {destination}")
            destination.rename(previous)
        try:
            staging.rename(destination)
        except OSError:
            if previous.exists():
                previous.rename(destination)
            raise
    finally:
        # Preserve the backup when a filesystem failure prevents both installation and rollback.
        if not (lock / "previous-output").exists() or destination.exists():
            rmtree(lock)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--preview", action="store_true")
    mode.add_argument("--release", action="store_true")
    parser.add_argument("--base", default="/AndrewMeints/")
    args = parser.parse_args()
    if not BASE.fullmatch(args.base):
        parser.error("--base must be a slash-delimited absolute site prefix, e.g. /AndrewMeints/ or /")
    try:
        build(args.preview, args.base)
    except (OSError, KeyError, TypeError, ValueError) as error:
        parser.exit(1, f"Build failed: {error}\n")
    print("Built .preview/AndrewMeints/" if args.preview else "Built docs/")


if __name__ == "__main__":
    main()
