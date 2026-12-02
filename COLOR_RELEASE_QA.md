# Color and usability release - 2 December 2026

- Shared blue/teal layer on all seven HTML pages, with system sans typography, accessible small-label contrast and semantic status colors.
- Code-native SVG storefront illustration is explicitly labelled a concept, not live data.
- Home actions: check status, set up a store, watch the demo and try the scanner.
- Operator section links, larger camera buttons, readable dark surfaces, and narrow-screen header/controls.
- Fixed popstate handler resetting same-page anchor navigation to the top. User view changes still scroll to the top; browser history and anchor changes retain normal positioning.
- Existing reduced-motion support is preserved; decorative signal line stops for reduced motion.
- All 109 Node tests passed. Local replay confirmed Closed with saved activity. Browser inspected desktop Light/Dark and 320/390px widths without horizontal overflow. Evidence grid retains equal source/result columns.
- Production package: node build-pages.mjs; existing Cloudflare Pages project and D1 binding, no schema or account changes.
- Scope: visual/navigation changes. No new claims about physical ten-metre reading range, unattended CCTV or background trip alerts.
