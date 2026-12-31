# AndrewMeints
Personal Engineering Portfolio Website

## Preview locally

Use Python 3.10 or later. The build and link check use the standard library.

Place the private review assets in the sibling `ReviewAssets/assets/` directory. The required résumé is `ReviewAssets/assets/andrew-meints-resume.pdf`. Place reviewed image derivatives under `ReviewAssets/assets/images/<slug>/`, matching the paths in each case record. Keep source documents and QA evidence in the sibling `PrivateSources` and `QA` folders.

```powershell
python scripts/build.py --preview --base /AndrewMeints/
python scripts/check.py --root .preview/AndrewMeints
python scripts/serve.py
```

Open [the local portfolio](http://127.0.0.1:8000/AndrewMeints/). Run the server from the checkout in a dedicated terminal. Stop it with Ctrl+C. Serve only the generated preview on loopback.

The local server also serves the portfolio’s custom recovery page on unknown URLs. For basic browsing with the stock Python server, use `python -m http.server 8000 --bind 127.0.0.1 --directory .preview`.

To test root hosting, build with `--base /`, run the checker with `--base /`, and run `python scripts/serve.py --base / --port 8001`. Rebuild with `--base /AndrewMeints/` to return to the normal preview path.

## Edit the site

Update `content/profile.json` for the introduction, skills, project order and contact details. Edit `content/projects/<slug>.json` for case studies. The figures use JPEG or PNG fallbacks, width and height in pixels, descriptive alt text, captions and an optional list of WebP variants. Add reviewed figures to the sibling asset folder before building. Shared markup lives in `templates/` and the stylesheet in `static/assets/css/site.css`.

Build into the generated preview directory to check changes. Keep the résumé, original source files, QA results and private derivatives out of Git.

## Browser checks

See [the browser-test instructions](tests/README.md) for the responsive matrix and private QA reports.

### Add portraits, project photographs and CAD files

For the portrait, add a figure record named `portrait` to `content/profile.json` and place its image and variants under `ReviewAssets/assets/images/profile/`. Use a 4:5 image with room around the face. It replaces the blue panel automatically.

Append more figures to the relevant project's `figures` array. Set each figure's `section` to the `id` of the case section it illustrates. The first figure is the default project index image. To feature an existing figure above the case sections, set the optional `hero.path` to that figure?s asset path. Set `hero.repeat_in_section` to true when the opening figure should also appear with its original section. Set a separate `cover` record if the project grid needs a different view. Keep each image's original proportions and include alt text, dimensions and a caption.

After changing a project opening image or the portrait, run `python scripts/prepare-social.py` with Pillow installed to frame the private share images. Stage the resulting `-social.jpg` files with the other approved assets for a release. The site builder itself still uses the standard library. Social tags use the canonical `PUBLIC_SITE` URL in `scripts/build.py`, even in the private preview.

When files are ready for review, stage approved CAD derivatives under `ReviewAssets/assets/cad/<slug>/`. Add a `cad_files` array to the matching case with entries such as `{"label": "Assembly model", "path": "assets/cad/<slug>/assembly.stl"}`. STL entries appear in the local interactive viewer; visitors can rotate, pan, zoom and reset each supplied mesh. The viewer loads the mesh directly in the browser and provides no download links. Record the expected units where they matter and review the derivative for proprietary geometry and identifying metadata. Add optional `"units": "mm"` only when the exported units are known, and optional project-level `cad_section_after` using an existing case section ID to position the viewer. The schema also accepts GLB, STEP, STP and 3MF for future integrations, but the current viewer displays STL. No external viewer service or asset request is needed.

Keep editable CAD originals private. For a SOLIDWORKS part intended for this viewer, export the actual complete geometry as binary STL using fine tessellation and explicitly recorded units (millimeters are convenient for these parts). Preserve the model origin where possible. The viewer does not infer an exploded assembly from separately supplied files; assembly placement data is required for any such view.

## Release after approval

The public portfolio uses Cloudflare Web Analytics for aggregate visits and performance. The manual browser beacon is loaded only on published, canonical portfolio URLs with no query string or fragment. Visitors using Global Privacy Control, Do Not Track, or the footer's opt-out are excluded. The opt-out preference is stored in the visitor's browser and applies to future page loads. The beacon is withheld when a referrer contains an unapproved URL path or domain. This trades some coverage for protection from personal data in URLs. Private previews, custom 404s and direct files such as the résumé do not load the beacon.

Use only assets cleared by Andrew. Stage reviewed web derivatives and the approved résumé at the declared paths under `static/assets/`. The release builder reads assets from that directory. Verify the repository and Pages base with Andrew before generation and deployment.

```powershell
python scripts/build.py --release --base /AndrewMeints/
python scripts/check.py --root docs
```

Inspect the exact deployment output locally before enabling GitHub Pages from `main /docs`. Publishing, changing visibility and pushing require approval from Andrew.
