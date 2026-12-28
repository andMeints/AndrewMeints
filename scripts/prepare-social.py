"""Frame the current opening images for social sharing. Requires Pillow."""

import argparse
from pathlib import Path

from PIL import Image, ImageOps

from build import ROOT, SOCIAL_HEIGHT, SOCIAL_WIDTH, social_figures, social_image_path, validate_content


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--asset-root", type=Path, default=ROOT.parent / "ReviewAssets",
                        help="Directory containing assets/images and receiving the framed JPEGs.")
    options = parser.parse_args()
    profile, projects, _ = validate_content()
    for figure in social_figures(profile, projects):
        source = options.asset_root / figure["path"]
        destination = options.asset_root / social_image_path(figure)
        with Image.open(source) as image:
            subject = ImageOps.exif_transpose(image).convert("RGBA")
            subject.thumbnail((SOCIAL_WIDTH - 48, SOCIAL_HEIGHT - 48), Image.Resampling.LANCZOS)
            frame = Image.new("RGB", (SOCIAL_WIDTH, SOCIAL_HEIGHT), "#171d2b")
            offset = ((SOCIAL_WIDTH - subject.width) // 2, (SOCIAL_HEIGHT - subject.height) // 2)
            frame.paste(subject, offset, subject)
            frame.save(destination, "JPEG", quality=89, optimize=True)
        print(destination.relative_to(options.asset_root))


if __name__ == "__main__":
    main()
