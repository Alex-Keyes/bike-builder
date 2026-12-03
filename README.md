# Bike Builder

An interactive **3D All-Types Custom Bike Configurator & Cost Estimator** built with **Vite, React, TypeScript, and Three.js**, configured for **Cloudflare Workers Static Assets**, plus a **Photo → Silhouette → Binary `.glb` Frame Pipeline**.

## Features
- **Interactive 3D WebGL Studio (Three.js)**: 360° orbit & zoom, 5 animated camera views (`Angled`, `Side`, `Drive`, `Front`, `Top`), `Pedal` drivetrain animation, 3D millimeter grid, Dark/Light studio theme, and PNG snapshot export.
- **14 Real-World Branded Frames**: Specialized Rockhopper Comp (1993), Trek 950 SingleTrack, GT Karakoram Triple Triangle, Specialized Diverge Comp, Surly Midnight Special, Cannondale Topstone, Specialized S-Works Tarmac SL8, Cannondale CAAD13, Bianchi Super Pista, Cinelli Vigorelli, Rivendell Clem Smith Jr., Linus Mixte 3, Salsa Fargo, and Surly Disc Trucker.
- **Real-Market Components & Cost Estimator**: Live itemized pricing across build condition tiers (`Used / Parts-Bin`, `Budget`, `Mid-Range`, `Dream`), budget target progress bar, inline custom price editing, **Owned ($0)** parts-bin toggle, weight estimate, and Markdown/JSON spec export.
- **Photo → Silhouette → `.glb` Pipeline** (`pipeline/`):
  - `npm run pipeline:ingest -- --url <bike-page-url>` — extracts product metadata & geometry table.
  - `npm run pipeline:from-photo -- --image <photo> --brand "Brand" --model "Model"` — extracts bike silhouette, wheelbase, tube profile, and paint colors, then compiles a binary glTF 2.0 `.glb` frame with embedded 3D sockets.
  - `npm run pipeline:build-glb` — compiles sample branded frames into `public/models/*.glb`.

## Quick Start
```bash
npm install
npm run dev
```

## Deploy to Cloudflare Workers
```bash
npx wrangler login
npm run deploy
```

## License
MIT
