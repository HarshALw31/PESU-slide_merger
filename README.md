# PESU Slides

A browser extension that downloads course slides from PESU Academy, named by class topic.

**Unofficial.** Not made or endorsed by PES University.

## Features
- Download one unit or a whole course
- Files named by unit, class number and topic
- Combine PDFs into one file with bookmarks
- Combine PPTX decks into one file with a section per topic

## Install
Chrome, Edge, Brave, Opera: open the extensions page, turn on Developer mode,
click **Load unpacked** and pick the `extension` folder.

Firefox 140+ (experimental): open `about:debugging`, click **This Firefox**,
then **Load Temporary Add-on** and pick `extension/manifest.json`.

## Use
Log in to PESU Academy, open a course's unit page and use the buttons at the bottom right.

## Privacy
Uses your existing login. It never asks for your password and sends nothing to third parties.

## Limits
- Speaker notes are kept only for the first deck in a combined PPTX
- Old `.ppt` files are downloaded separately
- Keep downloaded course material for your own use

## Credits
- [pdf-lib](https://github.com/Hopding/pdf-lib) and [JSZip](https://github.com/Stuk/jszip), see `licenses/`
- Slide link format learned from [pesu-slide-merger](https://github.com/AdityaK2204/pesu-slide-merger)
